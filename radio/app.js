/* ============================================================
   RETRO RADIO — fully functional retro interface
   Station source (free API):
     https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true
   ============================================================ */
(function () {
  'use strict';

  // -------------------------------------------------------------- config --
  var API_PATH = '/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true';
  var API_BASES = [
    'https://de1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
    'https://at1.api.radio-browser.info',
    'https://all.api.radio-browser.info'
  ];
  var LS_KEY = 'retro-radio.v1';
  var MAX_PRESETS = 10;
  var IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';
  // GitHub Pages is static hosting: call Radio Browser directly and play
  // station streams directly. Keep the Node proxy for local/server hosting.
  var IS_GITHUB_PAGES = location.hostname === 'github.io' ||
    location.hostname.slice(-10) === '.github.io';
  var USE_PROXY = IS_HTTP && !IS_GITHUB_PAGES;

  // --------------------------------------------------------------- elems --
  function $(id) { return document.getElementById(id); }

  var radio = $('radio');
  var audio = $('audio');

  var powerBtn = $('powerBtn');

  var lampFM = $('lampFM');
  var lampLive = $('lampLive');
  var lampStereo = $('lampStereo');

  var ledChannel = $('ledChannel');
  var ledStatus = $('ledStatus');
  var ledClock = $('ledClock');
  var ledStation = $('ledStation');
  var marquee = $('marquee');
  var ledMeta = $('ledMeta');
  var ledVol = $('ledVol');
  var ledTime = $('ledTime');
  var ledSleep = $('ledSleep');
  var ledMode = $('ledMode');
  var eq = $('eq');

  var tuneKnob = $('tuneKnob');
  var needleReadout = $('needleReadout');
  var prevBtn = $('prevBtn');
  var nextBtn = $('nextBtn');

  var playBtn = $('playBtn');
  var stopBtn = $('stopBtn');
  var muteBtn = $('muteBtn');
  var shuffleBtn = $('shuffleBtn');
  var refreshBtn = $('refreshBtn');

  var volKnob = $('volKnob');
  var volSlider = $('volSlider');
  var volDownBtn = $('volDownBtn');
  var volUpBtn = $('volUpBtn');

  var sleepTimer = $('sleepTimer');
  var presetGrid = $('presetGrid');

  var stationList = $('stationList');
  var search = $('search');

  // ---------------------------------------------------------------- state --
  var stations = [];
  var currentIndex = -1;      // index into `stations`
  var currentUuid = null;
  var powerOn = false;
  var playing = false;        // actual playback state
  var wantPlaying = false;    // user intent
  var muted = false;
  var volume = 0.8;
  var lastVolume = 0.8;
  var sleepTimeout = null;
  var sleepEndsAt = 0;
  var sleepTicker = null;
  var clockTimer = null;
  var autoAdvanceTimer = null;
  var autoAdvanceCount = 0;
  var elapsedTimer = null;
  var elapsedStart = 0;       // timestamp when (re)started

  // -------------------------------------------------------------- helpers --
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? pad(h) + ':' : '') + pad(m) + ':' + pad(s);
  }

  function streamUrl(s) {
    var u = (s && (s.url_resolved || s.url)) || '';
    if (!u) return '';
    if (USE_PROXY) return '/stream?url=' + encodeURIComponent(u);
    return u;
  }

  // ------------------------------------------------------------ persistence --
  function loadSaved() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveState() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        volume: volume, muted: muted, currentUuid: currentUuid, powerOn: powerOn
      }));
    } catch (e) { /* ignore */ }
  }

  // --------------------------------------------------------------- UI sync --
  function setStatus(text, kind) {
    ledStatus.textContent = text;
    ledStatus.classList.toggle('error', kind === 'error');
  }

  function syncPower() {
    powerBtn.classList.toggle('on', powerOn);
    powerBtn.setAttribute('aria-pressed', powerOn ? 'true' : 'false');
    radio.classList.toggle('off', !powerOn);
    radio.classList.toggle('on', powerOn);
    lampFM.classList.toggle('on', powerOn);
    if (!powerOn) { lampLive.classList.remove('on'); lampStereo.classList.remove('on'); }
  }

  function syncPlaying() {
    playing = !audio.paused && !audio.ended && !!audio.getAttribute('src');
    var on = playing && powerOn;
    radio.classList.toggle('playing', on);
    eq.classList.toggle('on', on);
    lampLive.classList.toggle('on', on);
    lampStereo.classList.toggle('on', on);
    playBtn.innerHTML = playing ? '❚❚ PAUSE' : '▶&#xFE0E; PLAY';
    playBtn.classList.toggle('active', playing);
    if (powerOn && !ledStatus.classList.contains('error')) {
      setStatus(playing ? 'PLAYING' : (wantPlaying ? 'TUNING…' : 'READY'));
    }
  }

  function syncVolume() {
    var pct = Math.round(volume * 100);
    volSlider.value = String(pct);
    ledVol.textContent = muted ? 'MUTE' : ('VOL ' + pct + '%');
    var ind = volKnob.querySelector('.knob-indicator');
    if (ind) ind.style.transform = 'rotate(' + (-135 + volume * 270) + 'deg)';
    muteBtn.classList.toggle('active', muted);
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    audio.volume = volume;
    audio.muted = muted;
  }

  function syncChannel() {
    var n = stations.length;
    var idx = currentIndex >= 0 ? currentIndex + 1 : 0;
    ledChannel.textContent = 'CH ' + pad(idx) + ' / ' + pad(n);
    needleReadout.textContent = 'CH ' + idx + ' / ' + n;
    var rot = (n > 1 && currentIndex >= 0) ? (-135 + (currentIndex / (n - 1)) * 270) : -135;
    var ind = tuneKnob.querySelector('.knob-indicator');
    if (ind) ind.style.transform = 'rotate(' + rot + 'deg)';

    var pres = presetGrid.querySelectorAll('.preset');
    for (var i = 0; i < pres.length; i++) pres[i].classList.toggle('active', i === currentIndex);

    var items = stationList.querySelectorAll('.station');
    for (var j = 0; j < items.length; j++) {
      items[j].classList.toggle('playing', parseInt(items[j].getAttribute('data-index'), 10) === currentIndex);
    }
  }

  function syncStationDisplay() {
    if (!powerOn) {
      ledStation.textContent = 'RETRO RADIO';
      ledMeta.textContent = 'TURN THE POWER ON';
      marquee.classList.remove('scroll');
      return;
    }
    var s = stations[currentIndex];
    if (!s) {
      ledStation.textContent = 'NO STATION';
      ledMeta.textContent = 'PRESS SCAN OR CHECK CONNECTION';
      marquee.classList.remove('scroll');
      return;
    }
    var name = (s.name || 'UNKNOWN').trim();
    var meta = [];
    if (s.country) meta.push(s.country);
    if (s.language) meta.push(s.language);
    if (s.codec) meta.push(s.codec);
    if (s.bitrate) meta.push(s.bitrate + ' kbps');
    if (s.votes != null) meta.push('★ ' + s.votes);
    if (s.tags) meta.push(String(s.tags).split(',').slice(0, 3).join(' · '));
    ledMeta.textContent = meta.join('   ·   ') || 'LIVE STREAM';
    var scroll = name.length > 18;
    marquee.classList.toggle('scroll', scroll);
    ledStation.textContent = scroll ? (name + '     ' + name + '     ') : name;
  }

  function renderPresets() {
    var html = '';
    for (var i = 0; i < MAX_PRESETS; i++) {
      var s = stations[i];
      var title = s ? escapeHtml((s.name || '').trim()) : 'empty';
      html += '<button class="preset" type="button" data-preset="' + i + '"' +
        (s ? '' : ' disabled') + ' title="' + title + '" aria-label="Preset ' + (i + 1) + ': ' + title + '">' + (i + 1) + '</button>';
    }
    presetGrid.innerHTML = html;
    var btns = presetGrid.querySelectorAll('.preset');
    for (var k = 0; k < btns.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function () { tuneTo(parseInt(btn.getAttribute('data-preset'), 10), { autoplay: true }); });
      })(btns[k]);
    }
    syncChannel();
  }

  function renderStations() {
    var q = (search.value || '').trim().toLowerCase();
    var list = stations.filter(function (s) {
      if (!q) return true;
      return (s.name || '').toLowerCase().indexOf(q) !== -1 ||
        (s.tags || '').toLowerCase().indexOf(q) !== -1 ||
        (s.language || '').toLowerCase().indexOf(q) !== -1;
    });

    if (!list.length) {
      stationList.innerHTML = '<li class="station-empty">No stations match.</li>';
      return;
    }

    var html = '';
    list.forEach(function (s) {
      var realIndex = stations.indexOf(s);
      var name = escapeHtml((s.name || 'Unknown').trim());
      var fav = s.favicon
        ? '<img class="station-fav" src="' + escapeHtml(s.favicon) + '" alt="" loading="lazy" onerror="this.remove()">'
        : '<span class="station-fav placeholder">♪</span>';
      var meta = [];
      if (s.country) meta.push(escapeHtml(s.country));
      if (s.codec) meta.push(escapeHtml(s.codec));
      if (s.bitrate) meta.push(escapeHtml(s.bitrate) + ' kbps');
      if (s.language) meta.push(escapeHtml(s.language));
      html += '<li class="station" role="button" tabindex="0" data-index="' + realIndex + '">' +
        '<span class="station-num">' + pad(realIndex + 1) + '</span>' +
        fav +
        '<span class="station-info"><span class="station-name">' + name + '</span>' +
        '<span class="station-meta">' + (meta.join(' · ') || 'live stream') + '</span></span>' +
        (realIndex === currentIndex ? '<span class="station-badge">ON AIR</span>' : '') +
        '</li>';
    });
    stationList.innerHTML = html;

    var items = stationList.querySelectorAll('.station');
    for (var i = 0; i < items.length; i++) {
      (function (item) {
        var idx = parseInt(item.getAttribute('data-index'), 10);
        item.addEventListener('click', function () { tuneTo(idx, { autoplay: true }); });
        item.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); tuneTo(idx, { autoplay: true }); }
        });
      })(items[i]);
    }
  }

  // ------------------------------------------------------------- stations --
  async function loadStations() {
    setStatus('SCANNING…');
    var sources = [];
    if (USE_PROXY) sources.push('/api/stations');
    API_BASES.forEach(function (b) { sources.push(b + API_PATH); });

    var lastErr = null;
    for (var i = 0; i < sources.length; i++) {
      try {
        var res = await fetch(sources[i], { headers: { 'Accept': 'application/json' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await res.json();
        if (!Array.isArray(data) || data.length === 0) throw new Error('empty');
        onStationsLoaded(data);
        return stations;
      } catch (e) { lastErr = e; }
    }
    setStatus('NO SIGNAL', 'error');
    ledMeta.textContent = 'COULD NOT REACH RADIO BROWSER API';
    stations = [];
    renderStations(); renderPresets(); syncChannel();
    throw lastErr || new Error('stations failed');
  }

  function onStationsLoaded(data) {
    stations = data.filter(function (s) { return s && (s.url_resolved || s.url); });
    if (currentUuid) {
      var found = -1;
      for (var i = 0; i < stations.length; i++) if (stations[i].stationuuid === currentUuid) { found = i; break; }
      currentIndex = found;
    }
    if (currentIndex >= stations.length) currentIndex = -1;
    renderStations(); renderPresets(); syncChannel(); syncStationDisplay();
    setStatus(powerOn ? 'READY' : 'READY');
  }

  // ---------------------------------------------------- Radio Browser tick --
  function registerClick(uuid) {
    if (!uuid || !USE_PROXY) return;
    try { fetch('/api/click/' + encodeURIComponent(uuid), { method: 'POST', keepalive: true }).catch(function () {}); }
    catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- tuning --
  async function tuneTo(index, opts) {
    opts = opts || {};
    if (!powerOn) { await setPower(true); }
    if (!stations.length) { try { await loadStations(); } catch (e) { return; } }
    if (!stations.length) return;

    var n = stations.length;
    index = ((index % n) + n) % n;
    currentIndex = index;
    var s = stations[index];
    currentUuid = s.stationuuid || null;

    var url = streamUrl(s);
    if (!url) { setStatus('NO STREAM', 'error'); return; }

    wantPlaying = opts.autoplay !== undefined ? !!opts.autoplay : true;
    resetElapsed();
    clearTimeout(autoAdvanceTimer);
    setStatus('TUNING…');

    try { audio.pause(); } catch (e) {}
    audio.src = url;
    audio.load();

    syncChannel(); syncStationDisplay(); renderStations(); saveState();
    registerClick(currentUuid);

    if (wantPlaying) { play(); }
  }

  function next() { if (stations.length) tuneTo(currentIndex + 1, { autoplay: playing || wantPlaying }); }
  function prev() { if (stations.length) tuneTo(currentIndex - 1, { autoplay: playing || wantPlaying }); }

  function randomStation() {
    if (!stations.length) return;
    var n = stations.length;
    var i = currentIndex;
    if (n > 1) { do { i = Math.floor(Math.random() * n); } while (i === currentIndex); }
    tuneTo(i, { autoplay: true });
  }

  // -------------------------------------------------------------- transport --
  async function play() {
    if (!powerOn) { await setPower(true); }
    if (!stations.length) { try { await loadStations(); } catch (e) { return; } }
    if (!stations.length) return;
    if (currentIndex < 0) { tuneTo(0, { autoplay: true }); return; }
    if (!audio.getAttribute('src')) { audio.src = streamUrl(stations[currentIndex]); audio.load(); }
    wantPlaying = true;
    try { await audio.play(); autoAdvanceCount = 0; }
    catch (e) { setStatus('PRESS PLAY', 'error'); wantPlaying = false; }
    syncPlaying();
  }

  function pause() { wantPlaying = false; audio.pause(); syncPlaying(); }

  function togglePlay() { if (!playing) { play(); } else { pause(); } }

  function stop() {
    wantPlaying = false;
    clearTimeout(autoAdvanceTimer);
    audio.pause();
    try { audio.removeAttribute('src'); audio.load(); } catch (e) {}
    resetElapsed();
    setStatus(powerOn ? 'STOPPED' : 'POWERED OFF');
    syncPlaying();
  }

  // ----------------------------------------------------------------- power --
  async function setPower(on) {
    if (on === powerOn) return;
    powerOn = on;
    syncPower(); saveState();

    if (on) {
      wantPlaying = true;
      startClock(); syncStationDisplay(); setStatus('READY');
      if (!stations.length) { try { await loadStations(); } catch (e) { return; } }
      syncChannel(); syncStationDisplay();
    } else {
      wantPlaying = false;
      clearTimeout(autoAdvanceTimer);
      clearSleepTimer();
      audio.pause();
      try { audio.removeAttribute('src'); audio.load(); } catch (e) {}
      resetElapsed();
      setStatus('POWERED OFF');
      syncPlaying(); syncStationDisplay(); stopClock();
    }
  }

  async function togglePower() {
    if (powerOn) { await setPower(false); return; }
    await setPower(true);
    wantPlaying = true;
    if (currentIndex >= 0) tuneTo(currentIndex, { autoplay: true });
    else if (stations.length) tuneTo(0, { autoplay: true });
  }

  // ---------------------------------------------------------------- volume --
  function setVolume(v, persist) {
    volume = clamp(v, 0, 1);
    if (volume > 0) lastVolume = volume;
    syncVolume();
    if (persist !== false) saveState();
  }
  function volumeUp() { setVolume(volume + 0.05); if (muted) setMuted(false); }
  function volumeDown() { setVolume(volume - 0.05); }
  function setMuted(m) { muted = m; syncVolume(); saveState(); }
  function toggleMute() { setMuted(!muted); }

  // ------------------------------------------------------------ sleep timer --
  function setSleep(minutes) {
    clearSleepTimer();
    if (!minutes) { ledSleep.textContent = ''; return; }
    sleepEndsAt = Date.now() + minutes * 60000;
    sleepTimeout = setTimeout(function () { stop(); clearSleepTimer(); setStatus('SLEEP'); }, minutes * 60000);
    sleepTicker = setInterval(updateSleepLabel, 1000);
    updateSleepLabel();
  }
  function updateSleepLabel() {
    var rem = Math.max(0, sleepEndsAt - Date.now());
    ledSleep.textContent = 'SLEEP ' + fmtTime(rem / 1000);
  }
  function clearSleepTimer() {
    if (sleepTimeout) clearTimeout(sleepTimeout);
    if (sleepTicker) clearInterval(sleepTicker);
    sleepTimeout = null; sleepTicker = null; sleepEndsAt = 0;
    ledSleep.textContent = '';
    if (sleepTimer) sleepTimer.value = '0';
  }

  // --------------------------------------------------------------- elapsed --
  function resetElapsed() { elapsedStart = Date.now(); ledTime.textContent = '00:00'; }
  function startElapsedTimer() {
    stopElapsedTimer();
    elapsedStart = Date.now();
    elapsedTimer = setInterval(function () { ledTime.textContent = fmtTime((Date.now() - elapsedStart) / 1000); }, 250);
  }
  function stopElapsedTimer() { if (elapsedTimer) clearInterval(elapsedTimer); elapsedTimer = null; }

  // ----------------------------------------------------------------- clock --
  function startClock() { stopClock(); updateClock(); clockTimer = setInterval(updateClock, 1000); }
  function stopClock() { if (clockTimer) clearInterval(clockTimer); clockTimer = null; }
  function updateClock() { ledClock.textContent = new Date().toLocaleTimeString(); }

  // ------------------------------------------------------- stream errors --
  function handleStreamError() {
    if (!powerOn) return;
    setStatus('SIGNAL LOST', 'error');
    syncPlaying();
    if (wantPlaying && stations.length > 1 && autoAdvanceCount < stations.length) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = setTimeout(function () { autoAdvanceCount++; next(); }, 1500);
    }
  }

  // --------------------------------------------------------- knob dragging --
  function attachKnob(knob, handlers) {
    if (!knob) return;
    var dragging = false, lastAngle = 0;

    function center() { var r = knob.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    function angleFrom(e) { var c = center(); return Math.atan2(e.clientY - c.y, e.clientX - c.x); }

    knob.addEventListener('pointerdown', function (e) {
      dragging = true; lastAngle = angleFrom(e);
      try { knob.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
      if (handlers.onStart) handlers.onStart();
    });
    knob.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var a = angleFrom(e);
      var d = a - lastAngle;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      lastAngle = a;
      if (handlers.onDrag) handlers.onDrag(d, e);
    });
    function end() { dragging = false; }
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
  }

  // -------------------------------------------------------------- keyboard --
  function onKeyDown(e) {
    var tag = (e.target && e.target.tagName) || '';
    var el = e.target || {};
    // don't hijack typing
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    var isSpace = (e.key === ' ' || e.key === 'Spacebar');
    // let native buttons activate themselves on Space/Enter; avoid double-fire
    if (isSpace && (tag === 'BUTTON' || el.getAttribute('role') === 'button')) return;
    switch (e.key) {
      case ' ': case 'Spacebar': e.preventDefault(); togglePlay(); break;
      case 'ArrowRight': e.preventDefault(); next(); break;
      case 'ArrowLeft': e.preventDefault(); prev(); break;
      case 'ArrowUp': e.preventDefault(); volumeUp(); break;
      case 'ArrowDown': e.preventDefault(); volumeDown(); break;
      case 'm': case 'M': toggleMute(); break;
      case 'p': case 'P': togglePower(); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ init --
  async function init() {
    var saved = loadSaved();
    volume = (typeof saved.volume === 'number') ? clamp(saved.volume, 0, 1) : 0.8;
    lastVolume = volume || 0.8;
    muted = !!saved.muted;
    currentUuid = saved.currentUuid || null;
    powerOn = false;

    // transport
    playBtn.addEventListener('click', togglePlay);
    stopBtn.addEventListener('click', stop);
    muteBtn.addEventListener('click', toggleMute);
    shuffleBtn.addEventListener('click', randomStation);
    refreshBtn.addEventListener('click', function () { loadStations().catch(function () {}); });
    prevBtn.addEventListener('click', prev);
    nextBtn.addEventListener('click', next);
    powerBtn.addEventListener('click', togglePower);

    // volume
    volDownBtn.addEventListener('click', volumeDown);
    volUpBtn.addEventListener('click', volumeUp);
    volSlider.addEventListener('input', function () { setVolume(parseInt(volSlider.value, 10) / 100); if (muted) setMuted(false); });
    volKnob.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); volumeUp(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); volumeDown(); }
    });

    // tuning knob: drag + arrows + wheel
    var tuneAccum = 0, TUNE_STEP = Math.PI / 5;
    attachKnob(tuneKnob, {
      onStart: function () { tuneAccum = 0; },
      onDrag: function (d) {
        tuneAccum += d;
        while (tuneAccum >= TUNE_STEP) { tuneAccum -= TUNE_STEP; next(); }
        while (tuneAccum <= -TUNE_STEP) { tuneAccum += TUNE_STEP; prev(); }
      }
    });
    tuneKnob.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); prev(); }
    });
    tuneKnob.addEventListener('wheel', function (e) { e.preventDefault(); if (e.deltaY < 0) next(); else prev(); }, { passive: false });

    // volume knob drag
    attachKnob(volKnob, { onDrag: function (d) { setVolume(volume + d / Math.PI); if (muted) setMuted(false); } });

    // sleep + search + keyboard
    sleepTimer.addEventListener('change', function () { setSleep(parseInt(sleepTimer.value, 10) || 0); });
    search.addEventListener('input', renderStations);
    document.addEventListener('keydown', onKeyDown);

    // ---- audio element events ----
    audio.addEventListener('play', function () { syncPlaying(); startElapsedTimer(); });
    audio.addEventListener('playing', function () { autoAdvanceCount = 0; setStatus('PLAYING'); syncPlaying(); });
    audio.addEventListener('pause', syncPlaying);
    audio.addEventListener('ended', syncPlaying);
    audio.addEventListener('waiting', function () { setStatus('BUFFERING…'); });
    audio.addEventListener('stalled', function () { setStatus('BUFFERING…'); });
    audio.addEventListener('canplay', syncPlaying);
    audio.addEventListener('loadedmetadata', syncPlaying);
    audio.addEventListener('error', handleStreamError);
    audio.addEventListener('volumechange', syncVolume);

    // ---- boot ----
    audio.preload = 'none';
    syncVolume(); syncPower(); syncPlaying(); resetElapsed();
    setStatus('POWERED OFF');
    ledMode.textContent = 'FM STEREO';

    try { await loadStations(); } catch (e) { /* status already set */ }

    if (saved.powerOn) { togglePower(); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
