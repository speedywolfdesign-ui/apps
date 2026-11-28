'use strict';

/**
 * Retro Radio — zero-dependency Node server.
 *
 *  - Serves the retro frontend (index.html / style.css / app.js).
 *  - GET /api/stations  -> proxies the Radio Browser free API with a proper
 *    User-Agent, trying several mirrors. Returns the raw station array.
 *  - GET /stream?url=…  -> pipes an audio stream through this server, adding
 *    CORS headers and upgrading mixed content. This is what makes playback
 *    reliable in the browser.
 *
 * Station source (exactly as requested):
 *   https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const PORT = Number(process.env.PORT) || 8787;
const ROOT = __dirname;

const API_PATH = '/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true';
const API_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://all.api.radio-browser.info',
];

// Radio Browser asks clients to send a contactable User-Agent.
const USER_AGENT = 'RetroRadio/1.0 (+https://api.radio-browser.info)';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

// ---------------------------------------------------------------- stations --

async function fetchStations() {
  let lastError = null;
  for (const base of API_MIRRORS) {
    try {
      const res = await fetch(base + API_PATH, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (!res.ok) {
        lastError = new Error(base + ' -> HTTP ' + res.status);
        continue;
      }
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) return data;
      lastError = new Error(base + ' -> empty response');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('all Radio Browser mirrors failed');
}

// ------------------------------------------------------------------ stream --

async function proxyStream(req, res, targetUrl) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('bad url');
    return;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('unsupported protocol');
    return;
  }

  let upstream;
  try {
    upstream = await fetch(parsed.href, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        'Icy-MetaData': '0',
      },
      redirect: 'follow',
    });
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('upstream unreachable: ' + err.message);
    return;
  }

  if (!upstream.ok && upstream.status !== 200) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('upstream HTTP ' + upstream.status);
    try { await upstream.body?.cancel(); } catch (_) {}
    return;
  }

  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache, no-store',
  };
  const contentType = upstream.headers.get('content-type');
  headers['Content-Type'] = contentType || 'audio/mpeg';
  for (const [key, value] of upstream.headers) {
    const k = key.toLowerCase();
    if (k.startsWith('icy-') || k.startsWith('ice-') || k === 'x-audiocast-name') {
      headers[key] = value;
    }
  }

  res.writeHead(200, headers);

  if (req.method === 'HEAD') {
    res.end();
    try { await upstream.body?.cancel(); } catch (_) {}
    return;
  }

  if (!upstream.body) {
    res.end();
    return;
  }

  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => { try { res.destroy(); } catch (_) {} });
  res.on('close', () => { try { stream.destroy(); } catch (_) {} });
  stream.pipe(res);
}

// ------------------------------------------------------------------ static --

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  let filePath;
  try {
    filePath = path.join(ROOT, decodeURIComponent(rel));
  } catch (_) {
    res.writeHead(400); res.end('bad path'); return;
  }
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

// ------------------------------------------------------------------ server --

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (_) {
    res.writeHead(400); res.end('bad request'); return;
  }

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    });
    res.end();
    return;
  }

  if (url.pathname === '/api/stations') {
    try {
      const stations = await fetchStations();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      });
      res.end(JSON.stringify(stations));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // Radio Browser asks clients to report a click when a station is played.
  if (url.pathname.startsWith('/api/click/')) {
    const uuid = decodeURIComponent(url.pathname.slice('/api/click/'.length));
    if (uuid) {
      try {
        await fetch(API_MIRRORS[0] + '/json/url/' + encodeURIComponent(uuid), {
          headers: { 'User-Agent': USER_AGENT },
        });
      } catch (_) { /* best effort */ }
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/stream') {
    const target = url.searchParams.get('url');
    if (!target) { res.writeHead(400); res.end('missing url'); return; }
    await proxyStream(req, res, target);
    return;
  }

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end('method not allowed'); return;
  }

  serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
  console.log('');
  console.log('  ◉ RETRO RADIO is live');
  console.log('  → http://localhost:' + PORT);
  console.log('');
  console.log('  stations: ' + API_MIRRORS[0] + API_PATH);
  console.log('  (+ ' + (API_MIRRORS.length - 1) + ' mirror fallbacks, stream proxy on /stream)');
  console.log('');
});
