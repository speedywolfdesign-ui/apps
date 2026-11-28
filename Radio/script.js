/* ============================================================
   script.js — Sci-fi global telemetry dashboard
   3D holographic globe (canvas 2D orthographic) + HUD panels
   NOTE: synthetic demo data — not real Meta/Facebook telemetry.
   ============================================================ */
(function () {
  "use strict";

  const D = window.AetherData || { COUNTRIES: [], EVENT_TYPES: [], ARCS: [], REGIONS: [], EXTRA_POINTS: {}, GLOBAL_TOTAL: 0 };
  const COUNTRIES = D.COUNTRIES || [];
  const EVENT_TYPES = D.EVENT_TYPES || [];
  const ARCS = D.ARCS || [];
  const EXTRA = D.EXTRA_POINTS || {};

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, c) => (c || document).querySelector(s);

  // color palette
  const CYAN = "#00f0ff", BLUE = "#2b7fff", MAGENTA = "#ff2bd6", GREEN = "#39ff14", AMBER = "#ffb800";
  const REGION_COLORS = { Americas: CYAN, EMEA: MAGENTA, APAC: GREEN, LATAM: AMBER };

  /* ---------- state ---------- */
  let activeRegion = "ALL";
  let searchTerm = "";
  let selectedCode = null;
  let autoRotate = !reducedMotion;

  // globe orientation
  let rotY = 0.4, rotX = -0.35, zoom = 1;
  let dragging = false, lastPX = 0, lastPY = 0;
  let hoveredMarker = null;
  const markerScreen = []; // {x,y,z,country}

  /* ---------- helpers ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const D2R = Math.PI / 180;

  function fmt(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return Math.round(n).toString();
  }
  function fmtFull(n) { return Math.round(n).toLocaleString(); }

  // canvas sizing with DPR
  function fitCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width)), h = Math.max(1, Math.floor(r.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  /* ---------- 3D math ---------- */
  function llToVec(latDeg, lonDeg) {
    const lat = latDeg * D2R, lon = lonDeg * D2R;
    return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
  }
  function rotateY(v, a) { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }
  function rotateX(v, a) { const c = Math.cos(a), s = Math.sin(a); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; }
  function orient(v) { return rotateX(rotateY(v, rotY), rotX); }
  function slerp(a, b, t) {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    dot = clamp(dot, -1, 1);
    const om = Math.acos(dot);
    if (om < 1e-4) return a.slice();
    const so = Math.sin(om);
    const s0 = Math.sin((1 - t) * om) / so, s1 = Math.sin(t * om) / so;
    return [a[0] * s0 + b[0] * s1, a[1] * s0 + b[1] * s1, a[2] * s0 + b[2] * s1];
  }

  /* ---------- filtering ---------- */
  function filtered() {
    const t = searchTerm.trim().toLowerCase();
    return COUNTRIES.filter((c) =>
      (activeRegion === "ALL" || c.region === activeRegion) &&
      (t === "" || c.name.toLowerCase().includes(t) || c.code.toLowerCase().includes(t))
    );
  }
  // globe markers respect region filter but not text search (so search highlights, list filters)
  function globeCountries() {
    return COUNTRIES.filter((c) => activeRegion === "ALL" || c.region === activeRegion);
  }

  /* ================= GLOBE ================= */
  const globeCanvas = $("#globe");
  let globeCtx = null, gw = 0, gh = 0;

  function resizeGlobe() {
    const { ctx, w, h } = fitCanvas(globeCanvas);
    globeCtx = ctx; gw = w; gh = h;
  }

  function drawGlobe(time) {
    if (!globeCtx) return;
    const ctx = globeCtx;
    const cx = gw / 2, cy = gh / 2;
    const R = Math.min(gw, gh) * 0.40 * zoom;

    ctx.clearRect(0, 0, gw, gh);

    // outer glow
    const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.25);
    glow.addColorStop(0, "rgba(0,240,255,0.06)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2); ctx.fill();

    // sphere body
    const sphere = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    sphere.addColorStop(0, "rgba(20, 45, 70, 0.85)");
    sphere.addColorStop(0.7, "rgba(8, 18, 32, 0.95)");
    sphere.addColorStop(1, "rgba(4, 10, 18, 1)");
    ctx.fillStyle = sphere; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // rim light
    ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(0,240,255,0.5)";
    ctx.shadowColor = CYAN; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0;

    // project helper bound to current size
    const proj = (v, scale) => {
      const s = scale || 1;
      const o = orient(v);
      return { x: cx + o[0] * R * s, y: cy - o[1] * R * s, z: o[2] * s };
    };

    // graticule dots
    ctx.save();
    for (let lat = -80; lat <= 80; lat += 12) {
      for (let lon = 0; lon < 360; lon += 12) {
        const p = proj(llToVec(lat, lon));
        if (p.z < -0.15) continue;
        const a = clamp((p.z + 0.15) / 1.15, 0, 1);
        const size = 0.6 + p.z * 0.8;
        ctx.fillStyle = `rgba(0,240,255,${(0.10 + a * 0.35).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.4, size), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // latitude rings (subtle) for front hemisphere
    ctx.strokeStyle = "rgba(43,127,255,0.10)"; ctx.lineWidth = 0.7;
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath(); let started = false;
      for (let lon = 0; lon <= 360; lon += 4) {
        const p = proj(llToVec(lat, lon));
        if (p.z < 0) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // ---- connection arcs ----
    const codeMap = {};
    COUNTRIES.forEach((c) => { codeMap[c.code] = llToVec(c.lat, c.lon); });
    Object.keys(EXTRA).forEach((k) => { codeMap[k] = llToVec(EXTRA[k].lat, EXTRA[k].lon); });

    const arcPhase = reducedMotion ? 0 : (time * 0.0002) % 1;
    ctx.lineWidth = 1;
    for (const [aCode, bCode] of ARCS) {
      const a = codeMap[aCode], b = codeMap[bCode];
      if (!a || !b) continue;
      // skip arcs whose endpoints are on hidden hemisphere
      const pa = orient(a), pb = orient(b);
      if (pa[2] < -0.3 && pb[2] < -0.3) continue;

      const N = 40;
      ctx.strokeStyle = "rgba(255,43,214,0.30)";
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = reducedMotion ? 0 : -arcPhase * 40;
      ctx.beginPath(); let started = false;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const mid = slerp(a, b, t);
        const lift = 1 + 0.22 * Math.sin(Math.PI * t);
        const p = proj(mid, lift);
        if (p.z < -0.25) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // ---- country markers ----
    markerScreen.length = 0;
    const list = globeCountries();
    const maxUsers = Math.max(1, ...COUNTRIES.map((c) => c.users));
    // draw back markers first, front last
    const projected = list.map((c) => {
      const p = proj(llToVec(c.lat, c.lon));
      return { p, c };
    }).sort((a, b) => a.p.z - b.p.z);

    const pulse = reducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(time * 0.004));

    for (const { p, c } of projected) {
      const front = p.z > -0.05;
      const size = 2.2 + Math.sqrt(c.users / maxUsers) * 9;
      const color = REGION_COLORS[c.region] || CYAN;
      const isSel = c.code === selectedCode;
      const isHover = hoveredMarker && hoveredMarker.country.code === c.code;

      markerScreen.push({ x: p.x, y: p.y, z: p.z, country: c, size });

      // pulsing ring
      if (front && !reducedMotion) {
        const ringR = size + pulse * 8;
        ctx.strokeStyle = hexA(color, 0.4 * (1 - pulse));
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2); ctx.stroke();
      }

      // marker dot
      ctx.globalAlpha = front ? 1 : 0.18;
      ctx.shadowColor = color; ctx.shadowBlur = front ? 12 : 0;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(p.x, p.y, size, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;

      // inner core
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.8, size * 0.35), 0, Math.PI * 2); ctx.fill();

      // selection ring
      if ((isSel || isHover) && front) {
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, size + 5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // ---- search highlight ring on matching country ----
    if (searchTerm.trim()) {
      const t = searchTerm.trim().toLowerCase();
      const hit = projected.find(({ c }) => c.name.toLowerCase().includes(t) || c.code.toLowerCase() === t);
      if (hit && hit.p.z > -0.05) {
        ctx.strokeStyle = AMBER; ctx.lineWidth = 2; ctx.shadowColor = AMBER; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(hit.p.x, hit.p.y, 16 + pulse * 6, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0;
      }
    }
  }

  function hexA(hex, a) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  /* globe interaction */
  function onPointerDown(e) { dragging = true; lastPX = e.clientX; lastPY = e.clientY; globeCanvas.setPointerCapture(e.pointerId); }
  function onPointerMove(e) {
    const rect = globeCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    if (dragging) {
      rotY += (e.clientX - lastPX) * 0.005;
      rotX = clamp(rotX + (e.clientY - lastPY) * 0.005, -1.45, 1.45);
      lastPX = e.clientX; lastPY = e.clientY;
    } else {
      updateHover(mx, my, rect);
    }
  }
  function onPointerUp(e) { dragging = false; try { globeCanvas.releasePointerCapture(e.pointerId); } catch (_) {} }
  function onWheel(e) { e.preventDefault(); zoom = clamp(zoom * (e.deltaY < 0 ? 1.08 : 0.92), 0.55, 2.4); }

  function updateHover(mx, my, rect) {
    // pick nearest front marker
    let best = null, bestD = 14;
    for (const m of markerScreen) {
      if (m.z < -0.05) continue;
      const d = Math.hypot(mx - m.x, my - m.y);
      if (d < bestD + m.size) { bestD = d; best = m; }
    }
    hoveredMarker = best;
    const tip = $("#tooltip");
    if (best) {
      const c = best.country;
      tip.hidden = false;
      tip.style.left = best.x + "px";
      tip.style.top = best.y + "px";
      tip.innerHTML = `
        <h4>${c.name} <span style="color:var(--text-dim)">${c.code}</span></h4>
        <div class="tt-row"><span>Users</span><b>${fmtFull(c.users)}</b></div>
        <div class="tt-row"><span>Share</span><b>${(c.users / D.GLOBAL_TOTAL * 100).toFixed(2)}%</b></div>
        <div class="tt-row"><span>Region</span><b>${c.region}</b></div>`;
    } else { tip.hidden = true; }
  }

  function onClick(e) {
    const rect = globeCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    let best = null, bestD = 16;
    for (const m of markerScreen) {
      if (m.z < -0.05) continue;
      const d = Math.hypot(mx - m.x, my - m.y);
      if (d < bestD + m.size) { bestD = d; best = m; }
    }
    if (best) selectCountry(best.country.code);
  }

  /* ================= COUNTRY LIST ================= */
  function renderList() {
    const list = filtered().sort((a, b) => b.users - a.users);
    const max = Math.max(1, ...list.map((c) => c.users));
    const wrap = $("#countryList");
    $("#nodeCount").textContent = list.length + " NODES";
    wrap.innerHTML = list.map((c, i) => `
      <div class="country-row ${c.code === selectedCode ? "selected" : ""}" data-code="${c.code}">
        <span class="country-rank">${String(i + 1).padStart(2, "0")}</span>
        <span><span class="country-name">${c.name}</span><br><span class="country-region">${c.region}</span></span>
        <span class="country-users">${fmt(c.users)}</span>
        <span class="country-bar"><i data-w="${(c.users / max * 100).toFixed(1)}"></i></span>
      </div>`).join("");

    // attach + animate bars
    wrap.querySelectorAll(".country-row").forEach((row) => {
      row.addEventListener("click", () => selectCountry(row.dataset.code));
    });
    requestAnimationFrame(() => {
      wrap.querySelectorAll(".country-bar > i").forEach((bar) => { bar.style.width = bar.dataset.w + "%"; });
    });
  }

  function selectCountry(code) {
    selectedCode = code;
    const c = COUNTRIES.find((x) => x.code === code);
    if (!c) return;
    renderList();
    const card = $("#nodeCard");
    card.innerHTML = `
      <div class="nc-grid">
        <span class="nc-name">${c.name} <span style="color:var(--text-dim)">· ${c.code} · ${c.region}</span></span>
        <span><span class="nc-label">USERS</span><span class="nc-value">${fmtFull(c.users)}</span></span>
        <span><span class="nc-label">GLOBAL SHARE</span><span class="nc-value">${(c.users / D.GLOBAL_TOTAL * 100).toFixed(2)}%</span></span>
        <span><span class="nc-label">COORD</span><span class="nc-value">${c.lat.toFixed(1)}, ${c.lon.toFixed(1)}</span></span>
      </div>`;
  }

  /* ================= SPARKLINES ================= */
  function makeSpark(canvasId, color) {
    const canvas = $(canvasId);
    const series = Array.from({ length: 40 }, () => Math.random());
    return {
      push(v) { series.push(v); if (series.length > 40) series.shift(); },
      draw() {
        const { ctx, w, h } = fitCanvas(canvas);
        ctx.clearRect(0, 0, w, h);
        const max = Math.max(...series, 0.001), min = Math.min(...series, 0);
        const range = max - min || 1;
        ctx.beginPath();
        series.forEach((v, i) => {
          const x = (i / (series.length - 1)) * w;
          const y = h - ((v - min) / range) * (h - 4) - 2;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.shadowColor = color; ctx.shadowBlur = 5; ctx.stroke(); ctx.shadowBlur = 0;
        // fill
        ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
        ctx.fillStyle = hexA(color, 0.12); ctx.fill();
      }
    };
  }

  /* ================= DONUT ================= */
  const donutCanvas = $("#donut");
  function drawDonut() {
    const { ctx, w, h } = fitCanvas(donutCanvas);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 6, inner = R * 0.58;
    const list = filtered();
    const totals = {};
    (D.REGIONS || []).forEach((r) => totals[r] = 0);
    list.forEach((c) => { totals[c.region] = (totals[c.region] || 0) + c.users; });
    const total = Object.values(totals).reduce((a, b) => a + b, 0) || 1;

    ctx.clearRect(0, 0, w, h);
    let start = -Math.PI / 2;
    const entries = Object.entries(totals).filter(([, v]) => v > 0);
    for (const [region, val] of entries) {
      const ang = (val / total) * Math.PI * 2;
      const color = REGION_COLORS[region] || CYAN;
      ctx.beginPath(); ctx.arc(cx, cy, R, start, start + ang); ctx.arc(cx, cy, inner, start + ang, start, true); ctx.closePath();
      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 8; ctx.fill(); ctx.shadowBlur = 0;
      start += ang;
    }
    // center
    ctx.fillStyle = "#0a1322"; ctx.beginPath(); ctx.arc(cx, cy, inner - 1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = CYAN; ctx.font = "600 13px Orbitron, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(fmt(total), cx, cy - 5);
    ctx.fillStyle = "#6f93a8"; ctx.font = "9px 'Share Tech Mono', monospace"; ctx.fillText("USERS", cx, cy + 9);

    // legend
    $("#legend").innerHTML = entries.sort((a, b) => b[1] - a[1]).map(([region, val]) => {
      const color = REGION_COLORS[region] || CYAN;
      return `<li><span class="sw" style="background:${color};color:${color}"></span>${region}<span class="pct">${(val / total * 100).toFixed(1)}%</span></li>`;
    }).join("");
  }

  /* ================= TIMELINE ================= */
  const timelineCanvas = $("#timeline");
  const timeline = Array.from({ length: 60 }, () => 0.3 + Math.random() * 0.3);
  function drawTimeline() {
    const { ctx, w, h } = fitCanvas(timelineCanvas);
    ctx.clearRect(0, 0, w, h);
    // grid
    ctx.strokeStyle = "rgba(0,240,255,0.08)"; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const y = (h / 4) * i; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const max = Math.max(...timeline, 0.001), min = Math.min(...timeline, 0);
    const range = max - min || 1;
    // area
    ctx.beginPath();
    timeline.forEach((v, i) => { const x = (i / (timeline.length - 1)) * w; const y = h - ((v - min) / range) * (h - 10) - 5; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.strokeStyle = CYAN; ctx.lineWidth = 1.6; ctx.shadowColor = CYAN; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, "rgba(0,240,255,0.25)"); grad.addColorStop(1, "rgba(0,240,255,0)");
    ctx.fillStyle = grad; ctx.fill();
    $("#timelineMeta").textContent = "PEAK " + (max * 100).toFixed(0) + " · NOW " + (timeline[timeline.length - 1] * 100).toFixed(0);
  }

  /* ================= FEED ================= */
  function pushFeed() {
    const list = globeCountries();
    if (!list.length) return;
    const c = list[Math.floor(Math.random() * list.length)];
    const ev = EVENT_TYPES[Math.floor(Math.random() * EVENT_TYPES.length)];
    const feed = $("#feed");
    const item = document.createElement("div");
    item.className = "feed-item " + ev.color;
    item.innerHTML = `<span class="feed-tag">${ev.tag}</span><span class="feed-text"><b>${c.name}</b> · ${ev.label}</span><span class="feed-time">${clockString()}</span>`;
    feed.prepend(item);
    while (feed.children.length > 40) feed.lastChild.remove();
  }

  /* ================= METRICS ================= */
  const sparkDau = makeSpark("#sparkDau", CYAN);
  const sparkPosts = makeSpark("#sparkPosts", GREEN);
  const sparkLikes = makeSpark("#sparkLikes", MAGENTA);

  const onlineNow = { v: 0 };
  let baseOnline = 0;

  function updateMetrics() {
    // synthetic live numbers
    const dau = Math.round(D.GLOBAL_TOTAL * 0.62 * (0.97 + Math.random() * 0.06));
    const posts = Math.round(95000 * (0.8 + Math.random() * 0.4));
    const likes = Math.round(420000 * (0.8 + Math.random() * 0.4));
    baseOnline = Math.round(D.GLOBAL_TOTAL * 0.34);
    onlineNow.v = baseOnline * (0.96 + Math.random() * 0.08);

    setText("#mDau", fmt(dau));
    setText("#mPosts", fmt(posts));
    setText("#mLikes", fmt(likes));
    setText("#onlineNow", fmt(Math.round(onlineNow.v)));
    setText("#signalsSec", fmt(posts + likes));

    sparkDau.push(0.5 + Math.random() * 0.4); sparkDau.draw();
    sparkPosts.push(0.4 + Math.random() * 0.5); sparkPosts.draw();
    sparkLikes.push(0.4 + Math.random() * 0.5); sparkLikes.draw();

    timeline.push(0.3 + Math.random() * 0.55); if (timeline.length > 60) timeline.shift();
    drawTimeline();
  }

  function setText(sel, txt) { const el = $(sel); if (el) el.textContent = txt; }

  /* total users count-up */
  function countUp(el, to, dur) {
    const start = performance.now();
    function step(t) {
      const p = Math.min((t - start) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtFull(to * eased);
      if (p < 1) requestAnimationFrame(step); else el.textContent = fmtFull(to);
    }
    requestAnimationFrame(step);
  }

  /* ================= CLOCK + FPS ================= */
  function clockString() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }
  function updateClock() { setText("#clock", clockString()); }

  let frames = 0, lastFps = performance.now();
  function updateFps(t) {
    frames++;
    if (t - lastFps >= 1000) { setText("#fps", frames + " FPS"); frames = 0; lastFps = t; }
  }

  /* ================= BACKGROUND PARTICLES ================= */
  function initBgParticles() {
    const canvas = $("#bgParticles");
    if (!canvas || reducedMotion) return;
    let w = 0, h = 0; const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let parts = [];
    function resize() {
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      const ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      parts = Array.from({ length: Math.min(80, Math.floor(w * h / 22000)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15, r: Math.random() * 1.4 + 0.3
      }));
    }
    function draw() {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1; if (p.y < 0 || p.y > h) p.vy *= -1;
        ctx.fillStyle = "rgba(0,240,255,0.35)"; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      requestAnimationFrame(draw);
    }
    window.addEventListener("resize", resize);
    resize(); draw();
  }

  /* ================= WIRING ================= */
  function initFilters() {
    document.querySelectorAll(".chip[data-region]").forEach((chip) => {
      chip.addEventListener("click", () => {
        activeRegion = chip.dataset.region;
        document.querySelectorAll(".chip[data-region]").forEach((c) => c.classList.toggle("active", c === chip));
        renderList(); drawDonut();
      });
    });
    $("#search").addEventListener("input", (e) => { searchTerm = e.target.value; renderList(); });

    $("#toggleRotate").addEventListener("click", (e) => {
      autoRotate = !autoRotate;
      e.currentTarget.textContent = autoRotate ? "❚❚ PAUSE ORBIT" : "▶ RESUME ORBIT";
    });
    $("#resetView").addEventListener("click", () => { rotY = 0.4; rotX = -0.35; zoom = 1; });
  }

  function initGlobeEvents() {
    globeCanvas.addEventListener("pointerdown", onPointerDown);
    globeCanvas.addEventListener("pointermove", onPointerMove);
    globeCanvas.addEventListener("pointerup", onPointerUp);
    globeCanvas.addEventListener("pointerleave", () => { dragging = false; hoveredMarker = null; $("#tooltip").hidden = true; });
    globeCanvas.addEventListener("wheel", onWheel, { passive: false });
    globeCanvas.addEventListener("click", onClick);
  }

  /* ================= MAIN LOOP ================= */
  let lastTime = performance.now();
  function loop(time) {
    const dt = time - lastTime; lastTime = time;
    if (autoRotate && !dragging && !reducedMotion) rotY += dt * 0.00012;
    drawGlobe(time);
    updateFps(time);
    requestAnimationFrame(loop);
  }

  /* ================= INIT ================= */
  function init() {
    resizeGlobe();
    initBgParticles();
    initFilters();
    initGlobeEvents();
    renderList();
    drawDonut();
    drawTimeline();

    countUp($("#totalUsers"), D.GLOBAL_TOTAL, 2000);
    updateMetrics();
    pushFeed();
    updateClock();

    // resize observers
    const ro = new ResizeObserver(() => { resizeGlobe(); drawDonut(); drawTimeline(); });
    ro.observe($(".globe-wrap"));
    ro.observe(donutCanvas);
    ro.observe(timelineCanvas);
    window.addEventListener("resize", resizeGlobe);

    // globe readout
    setText("#globeReadout", globeCountries().length + " ACTIVE NODES · " + COUNTRIES.length + " TRACKED");

    // intervals
    setInterval(updateMetrics, 1200);
    setInterval(pushFeed, 1100);
    setInterval(updateClock, 1000);
    setInterval(() => { setText("#globeReadout", globeCountries().length + " ACTIVE NODES · " + COUNTRIES.length + " TRACKED"); }, 2000);

    // start loop
    requestAnimationFrame(loop);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
