(() => {
  'use strict';

  // ---------- Constants ----------
  // The logical world size follows the screen's shape (see fit()): landscape keeps a 720px-tall
  // world and widens it; portrait keeps a 900px-wide world and adds sky above.
  let W = 1280;
  let H = 720;
  let GROUND = 612; // y of the track surface where the tyres roll (always 108px above the bottom)
  let portrait = false;
  const K = 1.2; // bike + rider scale
  const SPEED = 420; // px / s
  const GRAV = 2000;
  const JUMP_V = 800;
  const GATE_AT = 5; // seconds of play before the finish gate appears
  const RIDER_SCREEN_X = 300;

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const ui = {
    title: $('title'),
    hud: $('hud'),
    timer: $('timer'),
    progBike: $('progBike'),
    progFill: $('progFill'),
    count: $('count'),
    hint: $('hint'),
    pause: $('pauseScreen'),
    bday: $('bday'),
    pauseBtn: $('pauseBtn'),
    muteBtn: $('muteBtn'),
    playBtn: $('playBtn'),
    replayBtn: $('replayBtn'),
    resumeBtn: $('resumeBtn'),
    help: $('helpScreen'),
    helpBtn: $('helpBtn'),
    titleHelpBtn: $('titleHelpBtn'),
    helpCloseBtn: $('helpCloseBtn'),
    fsButtons: document.querySelectorAll('.fs-btn'),
    jumpBtn: $('jumpBtn'),
    survey: $('survey'),
    surveyReply: $('surveyReply'),
    surveyButtons: document.querySelectorAll('#survey .faces button'),
    phase: $('phase'),
    stageLabels: document.querySelectorAll('.stage-label')
  };

  // Touch wording/sizing: start from the device type, then follow whatever the player actually uses.
  // Several signals, because some phone browsers report a fine pointer or hover support.
  const root = document.documentElement;
  const smallScreen = Math.min(window.screen.width, window.screen.height) <= 900;
  const isTouchDevice =
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(any-pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && smallScreen) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  root.classList.toggle('touch', isTouchDevice);

  // ---------- Layout ----------
  let ratio = 1;
  function fit() {
    // visualViewport excludes mobile browser toolbars, so the stage never hides under them
    const view = window.visualViewport;
    const width = view ? view.width : window.innerWidth;
    const height = view ? view.height : window.innerHeight;
    const aspect = width / Math.max(1, height);

    portrait = aspect < 1;
    if (portrait) {
      W = 900;
      H = Math.round(Math.min(2000, W / aspect));
    } else {
      H = 720;
      W = Math.round(Math.min(1800, Math.max(1024, H * aspect)));
      if (H * aspect < 1024) H = Math.round(W / aspect); // 4:3 tablets: add sky instead of side bars
    }
    GROUND = H - 108;
    root.classList.toggle('portrait', portrait);
    root.classList.toggle('narrow', !portrait && W < 1200);
    root.style.setProperty('--hs', portrait ? '1.6' : W < 1200 ? '1.15' : '1.45');

    const scale = Math.min(width / W, height / H);
    stage.style.width = `${W}px`;
    stage.style.height = `${H}px`;
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    // cap the backing store so big phones don't render a huge canvas
    ratio = Math.min(scale * (window.devicePixelRatio || 1), 2);
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  fit();

  // ---------- Helpers ----------
  const rnd = (seed) => {
    const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => {
    const c = clamp(t, 0, 1);
    return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
  };
  const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

  function poly(points) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let idx = 2; idx < points.length; idx += 2) ctx.lineTo(points[idx], points[idx + 1]);
    ctx.closePath();
  }
  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  // ---------- Audio (synthesised, no files) ----------
  const audio = { ctx: null, master: null, engine: null, engineGain: null, muted: false };
  function initAudio() {
    if (audio.ctx) {
      audio.ctx.resume();
      return;
    }
    try {
      const actx = new (window.AudioContext || window.webkitAudioContext)();
      const master = actx.createGain();
      master.gain.value = audio.muted ? 0 : 0.8;
      master.connect(actx.destination);
      const osc = actx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 50;
      const lowpass = actx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 380;
      const gain = actx.createGain();
      gain.gain.value = 0;
      osc.connect(lowpass).connect(gain).connect(master);
      osc.start();
      Object.assign(audio, { ctx: actx, master, engine: osc, engineGain: gain });
    } catch (err) {
      audio.ctx = null;
    }
  }
  function setEngine(level, freq) {
    if (!audio.ctx) return;
    const now = audio.ctx.currentTime;
    audio.engineGain.gain.setTargetAtTime(level, now, 0.12);
    audio.engine.frequency.setTargetAtTime(freq, now, 0.12);
  }
  function tone(freq, endFreq, dur, type, vol, delay = 0) {
    if (!audio.ctx) return;
    const start = audio.ctx.currentTime + delay;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain).connect(audio.master);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }
  function noise(dur, filterFreq, vol) {
    if (!audio.ctx) return;
    const actx = audio.ctx;
    const buffer = actx.createBuffer(1, Math.floor(actx.sampleRate * dur), actx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let idx = 0; idx < data.length; idx++) data[idx] = (Math.random() * 2 - 1) * (1 - idx / data.length);
    const src = actx.createBufferSource();
    src.buffer = buffer;
    const filter = actx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    const gain = actx.createGain();
    gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(audio.master);
    src.start();
  }
  // "Happy Birthday to You" (traditional melody)
  function playBirthdayTune() {
    const G4 = 392, A4 = 440, B4 = 494, C5 = 523, D5 = 587, E5 = 659, F5 = 698, G5 = 784;
    const notes = [
      [G4, 0.75], [G4, 0.25], [A4, 1], [G4, 1], [C5, 1], [B4, 2],
      [G4, 0.75], [G4, 0.25], [A4, 1], [G4, 1], [D5, 1], [C5, 2],
      [G4, 0.75], [G4, 0.25], [G5, 1], [E5, 1], [C5, 1], [B4, 1], [A4, 2],
      [F5, 0.75], [F5, 0.25], [E5, 1], [C5, 1], [D5, 1], [C5, 2.5]
    ];
    const beat = 0.4;
    let at = 0;
    for (const [freq, beats] of notes) {
      tone(freq, 0, beats * beat * 0.95, 'triangle', 0.16, at);
      tone(freq * 2, 0, beats * beat * 0.6, 'sine', 0.03, at);
      at += beats * beat;
    }
  }

  // ---------- Sprites ----------
  // Cut from the reference artwork on-device with tools/make_sprites.swift; frames match assets/sprites.json.
  const sheet = new Image();
  let sheetReady = false;
  sheet.onload = () => { sheetReady = true; };
  sheet.src = 'assets/sprites.png';
  const SPRITES = {
    ride: { x: 4, y: 4, w: 184, h: 144 },
    jump: { x: 192, y: 4, w: 201, h: 158 },
    stand: { x: 397, y: 4, w: 428, h: 408 },
    cheer: { x: 829, y: 4, w: 401, h: 425 }
  };
  const BIKE_WIDTH = 236; // on-screen width of the riding sprites
  // Victory close-ups: big and centered under the text in portrait, left of the text in landscape.
  function closeupLayout() {
    if (portrait) return { cx: W / 2, height: Math.min(H * 0.5, 880) };
    return { cx: W * 0.29, height: 560 * Math.min(1, W / 1280) };
  }

  // pivot: fraction of the sprite height, measured up from `bottom`, that rotation turns around
  function drawSprite(name, cx, bottom, scale, alpha = 1, angle = 0, pivot = 0) {
    if (!sheetReady || alpha <= 0) return;
    const frame = SPRITES[name];
    const w = frame.w * scale;
    const h = frame.h * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, bottom - h * pivot);
    ctx.rotate(angle);
    ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, -w / 2, -h * (1 - pivot), w, h);
    ctx.restore();
  }

  // ---------- Game state ----------
  let state = 'title'; // title | countdown | play | finishing | victory
  let paused = false;
  let clock = 0;
  let cam, bike, obstacles, gate, playTime, countT, vt, stopX, decel;
  let popups, dust, rockets, sparks, confetti, shake, jumpBuffer, flags, nextRocket, hintT;

  function reset() {
    cam = { x: 0 };
    bike = { x: RIDER_SCREEN_X, y: 0, vy: 0, angle: 0, speed: SPEED, air: false, wobble: 0 };
    obstacles = [
      // UX pain points to jump over; `tag` is the little sign staked behind each one
      { at: 1.3, type: 'mound', w: 120, h: 40, tag: ['SCOPE', 'CREEP'] },
      { at: 2.4, type: 'rock', w: 64, h: 44, decor: '404', tag: ['PAGE NOT', 'FOUND'] },
      { at: 3.4, type: 'log', w: 96, h: 32, decor: 'notes', tag: ['LAST-MINUTE', 'FEEDBACK'] },
      { at: 4.4, type: 'rock', w: 70, h: 46, decor: 'bug', tag: ['BUG IN', 'PROD'] }
    ].map((obs) => ({ ...obs, x: RIDER_SCREEN_X + 90 + SPEED * obs.at, hit: false, passed: false }));
    gate = null;
    playTime = 0;
    countT = 0;
    vt = 0;
    stopX = 0;
    decel = 0;
    popups = [];
    dust = [];
    rockets = [];
    sparks = [];
    confetti = [];
    shake = 0;
    jumpBuffer = 0;
    flags = {};
    nextRocket = 0;
    hintT = 0;
  }
  reset();

  // ---------- Flow ----------
  let lastCount = '';
  function showCount(text) {
    if (text === lastCount) return;
    lastCount = text;
    ui.count.textContent = text;
    ui.count.classList.remove('pop');
    void ui.count.offsetWidth; // restart the CSS animation
    if (text) {
      ui.count.classList.add('pop');
      if (text === 'GO!') tone(880, 0, 0.35, 'square', 0.08);
      else tone(520, 0, 0.18, 'square', 0.06);
    }
  }

  function startGame() {
    initAudio();
    reset();
    ui.title.classList.remove('show');
    ui.bday.classList.remove('show');
    ui.replayBtn.classList.remove('show');
    resetSurvey();
    phaseIdx = -1;
    ui.hud.classList.add('show');
    ui.jumpBtn.classList.add('show');
    state = 'countdown';
    countT = 2.4;
    lastCount = '';
    setEngine(0.05, 45);
  }

  function jump() {
    if (state !== 'play' && state !== 'finishing') return;
    if (bike.air) {
      jumpBuffer = 0.14; // remember an early press and jump on landing
      return;
    }
    bike.air = true;
    bike.vy = JUMP_V;
    tone(180, 520, 0.28, 'sawtooth', 0.05);
    for (let idx = 0; idx < 10; idx++) spawnDust(bike.x - 60 * K, 1.4);
  }

  function setPaused(value) {
    if (!['countdown', 'play', 'finishing'].includes(state)) value = false;
    paused = value;
    ui.pause.classList.toggle('show', paused);
    if (audio.ctx) {
      if (paused) audio.ctx.suspend();
      else audio.ctx.resume();
    }
  }

  function startVictory() {
    state = 'victory';
    vt = 0;
    bike.speed = 0;
    bike.angle = 0;
    ui.hud.classList.remove('show');
    ui.jumpBtn.classList.remove('show');
    setEngine(0, 30);
  }

  // ---------- Particles ----------
  function spawnDust(worldX, power = 1) {
    dust.push({
      x: worldX + (Math.random() - 0.5) * 16,
      y: GROUND - 4,
      vx: (-40 - Math.random() * 90) * power,
      vy: (-30 - Math.random() * 70) * power,
      age: 0,
      life: 0.5 + Math.random() * 0.5,
      size: 6 + Math.random() * 9
    });
  }
  function popup(text, worldX, color) {
    popups.push({ text, x: worldX, y: GROUND - 230, age: 0, color });
  }

  const FW_COLORS = ['#ff4fd8', '#ffd23f', '#4fc3ff', '#9b6bff', '#ff7a3d', '#7dff8a', '#ffffff'];
  function launchRocket() {
    // bursts fill the sky above the mountains, however tall the screen is
    const startY = GROUND - 90;
    const targetY = lerp(H * 0.06, Math.max(H * 0.06 + 60, GROUND - 400), Math.random());
    rockets.push({
      x: W * 0.12 + Math.random() * W * 0.76,
      y: startY,
      vx: (Math.random() - 0.5) * 80,
      vy: -Math.sqrt(2 * 240 * (startY - targetY)) * 1.08, // just enough to reach targetY
      targetY,
      color: FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)]
    });
    tone(300, 900, 0.5, 'sine', 0.025);
  }
  function burst(rocket) {
    const count = 70 + Math.floor(Math.random() * 40);
    const alt = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
    for (let idx = 0; idx < count; idx++) {
      const angle = (idx / count) * Math.PI * 2 + Math.random() * 0.1;
      const speed = 90 + Math.random() * 220;
      sparks.push({
        x: rocket.x,
        y: rocket.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: 1.1 + Math.random() * 0.8,
        color: Math.random() < 0.25 ? alt : rocket.color
      });
    }
    noise(0.7, 500 + Math.random() * 400, 0.5);
  }
  function spawnConfetti(amount) {
    const colors = ['#ffc61a', '#e12a2a', '#4fc3ff', '#7dff8a', '#ff4fd8', '#ffffff', '#ff7a3d'];
    for (let idx = 0; idx < amount; idx++) {
      confetti.push({
        x: Math.random() * W,
        y: -20 - Math.random() * 200,
        vx: (Math.random() - 0.5) * 60,
        vy: 80 + Math.random() * 120,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 10,
        w: 6 + Math.random() * 6,
        h: 10 + Math.random() * 8,
        phase: Math.random() * 10,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }
  }

  // ---------- Update ----------
  function update(dt) {
    clock += dt;

    if (state === 'title') {
      cam.x += 90 * dt;
    }

    if (state === 'countdown') {
      countT -= dt;
      if (countT > 1.6) showCount('3');
      else if (countT > 0.8) showCount('2');
      else if (countT > 0) showCount('1');
      else {
        showCount('GO!');
        state = 'play';
        hintT = 2.4;
        ui.hint.classList.add('show');
      }
      setEngine(0.05 + Math.sin(clock * 9) * 0.01, 45 + Math.abs(Math.sin(clock * 3)) * 18);
    }

    if (hintT > 0) {
      hintT -= dt;
      if (hintT <= 0) ui.hint.classList.remove('show');
    }
    if (lastCount === 'GO!' && state === 'play' && playTime > 0.75) showCount('');

    if (state === 'play' || state === 'finishing') updateRide(dt);
    if (state === 'victory') updateVictory(dt);

    // particles
    for (const puff of dust) {
      puff.age += dt;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.vy += 40 * dt;
      puff.size += 18 * dt;
    }
    dust = dust.filter((puff) => puff.age < puff.life);

    for (const pop of popups) pop.age += dt;
    popups = popups.filter((pop) => pop.age < 1);

    for (const rocket of rockets) {
      rocket.vy += 240 * dt;
      rocket.x += rocket.vx * dt;
      rocket.y += rocket.vy * dt;
      if (rocket.y <= rocket.targetY || rocket.vy > -80) {
        rocket.done = true;
        burst(rocket);
      }
    }
    rockets = rockets.filter((rocket) => !rocket.done);

    for (const spark of sparks) {
      spark.age += dt;
      spark.vy += 110 * dt;
      spark.vx *= 0.985;
      spark.vy *= 0.985;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
    }
    sparks = sparks.filter((spark) => spark.age < spark.life);

    for (const piece of confetti) {
      piece.vy = Math.min(piece.vy + 60 * dt, 160);
      piece.x += (piece.vx + Math.sin(clock * 3 + piece.phase) * 40) * dt;
      piece.y += piece.vy * dt;
      piece.rot += piece.vr * dt;
    }
    confetti = confetti.filter((piece) => piece.y < H + 30);

    shake = Math.max(0, shake - dt * 30);
  }

  function updateRide(dt) {
    if (state === 'play') {
      playTime += dt;
      bike.speed += (SPEED - bike.speed) * Math.min(1, dt * 1.2);
      if (playTime >= GATE_AT && !gate) {
        gate = { x: cam.x + W + 130, spawnBikeX: bike.x };
      }
    } else {
      bike.speed = Math.max(0, bike.speed - decel * dt);
      if (bike.x >= stopX - 2) bike.speed = Math.min(bike.speed, 20);
    }

    bike.x += bike.speed * dt;
    if (state === 'play') cam.x = bike.x - RIDER_SCREEN_X;

    // vertical motion
    if (bike.air) {
      bike.vy -= GRAV * dt;
      bike.y += bike.vy * dt;
      if (bike.y <= 0) {
        bike.y = 0;
        bike.vy = 0;
        bike.air = false;
        for (let idx = 0; idx < 14; idx++) spawnDust(bike.x - 40 * K + Math.random() * 80, 1.2);
        noise(0.18, 180, 0.35);
        shake = Math.max(shake, 3);
        if (jumpBuffer > 0) {
          jumpBuffer = 0;
          jump();
        }
      }
    }
    jumpBuffer = Math.max(0, jumpBuffer - dt);

    const targetAngle = bike.air
      ? -0.24 * (bike.vy / JUMP_V) - 0.04
      : Math.sin(clock * 34) * 0.07 * bike.wobble;
    bike.angle += (targetAngle - bike.angle) * Math.min(1, dt * 9);
    bike.wobble = Math.max(0, bike.wobble - dt * 1.4);

    if (!bike.air && bike.speed > 60 && Math.random() < dt * 30) spawnDust(bike.x - 64 * K);

    // obstacles
    for (const obs of obstacles) {
      if (obs.hit || obs.passed) continue;
      const core = obs.w * 0.35;
      const overlap = bike.x + 55 * K > obs.x - core && bike.x - 55 * K < obs.x + core;
      if (overlap && bike.y < obs.h - 6) {
        obs.hit = true;
        bike.speed *= 0.55;
        bike.air = true;
        bike.vy = 360;
        bike.wobble = 1;
        shake = 12;
        popup(['Needs iteration…', 'Back to the backlog!', 'Usability issue!'][Math.floor(Math.random() * 3)], obs.x, '#ff5a4f');
        noise(0.3, 140, 0.8);
        tone(160, 60, 0.3, 'square', 0.06);
      } else if (bike.x - 55 * K > obs.x + core) {
        obs.passed = true;
        popup(['Pixel perfect!', 'User approved!', 'Shipped!', 'Zero friction!'][Math.floor(Math.random() * 4)], obs.x, '#ffd23f');
        tone(660, 0, 0.12, 'square', 0.05);
        tone(990, 0, 0.18, 'square', 0.05, 0.1);
      }
    }

    // finish gate
    if (state === 'play' && gate && bike.x >= gate.x) {
      state = 'finishing';
      stopX = cam.x + Math.min(560, W * 0.6);
      const distance = Math.max(120, stopX - bike.x);
      decel = (bike.speed * bike.speed) / (2 * distance);
      popup('Launched! 🚀', gate.x, '#ffffff');
      tone(523, 0, 0.15, 'square', 0.07);
      tone(659, 0, 0.15, 'square', 0.07, 0.15);
      tone(784, 0, 0.35, 'square', 0.07, 0.3);
    }
    if (state === 'finishing' && bike.speed <= 0.5 && !bike.air) startVictory();

    const level = state === 'finishing' ? 0.03 + (bike.speed / SPEED) * 0.05 : 0.08;
    setEngine(level, 55 + (bike.speed / SPEED) * 45 + (bike.air ? 30 : 0));
  }

  function updateVictory(dt) {
    vt += dt;
    if (vt >= 0.6 && !flags.cut) {
      flags.cut = true;
      tone(300, 600, 0.25, 'sine', 0.05);
    }
    if (vt >= 2.7 && !flags.fireworks) {
      flags.fireworks = true;
      for (let idx = 0; idx < 3; idx++) launchRocket();
      nextRocket = 0.45;
    }
    if (flags.fireworks) {
      nextRocket -= dt;
      if (nextRocket <= 0) {
        launchRocket();
        if (Math.random() < 0.4) launchRocket();
        nextRocket = vt < 12 ? 0.35 + Math.random() * 0.35 : 0.8 + Math.random() * 0.6;
      }
    }
    if (vt >= 3.6 && !flags.text) {
      flags.text = true;
      ui.bday.classList.add('show');
      spawnConfetti(160);
      playBirthdayTune();
    }
    if (flags.text && confetti.length < 120) spawnConfetti(2);
    if (vt >= 6.2 && !flags.replay) {
      flags.replay = true;
      ui.replayBtn.classList.add('show');
    }
    if (vt >= 6.8 && !flags.survey) {
      flags.survey = true;
      ui.survey.classList.add('show');
    }
  }

  // ---------- End-of-ride survey ----------
  const SURVEY_REPLIES = [
    "Noted. Cake ships in the next release 🎂",
    'Fair. More fireworks added to the backlog 🎆',
    'Logged as a happy path ✅',
    'Best score ever! Happy birthday, Prasad! 🎉'
  ];
  function answerSurvey(button) {
    if (ui.survey.classList.contains('answered')) return;
    const mood = Number(button.dataset.mood);
    ui.survey.classList.add('answered');
    button.classList.add('picked');
    ui.surveyReply.textContent = SURVEY_REPLIES[mood];
    tone(660, 0, 0.12, 'square', 0.05);
    tone(880, 0, 0.2, 'square', 0.05, 0.1);
    if (mood === 3) {
      spawnConfetti(220);
      for (let idx = 0; idx < 4; idx++) launchRocket();
    }
  }
  function resetSurvey() {
    ui.survey.classList.remove('show', 'answered');
    ui.surveyReply.textContent = '';
    for (const button of ui.surveyButtons) button.classList.remove('picked');
  }

  // ---------- Drawing: scenery ----------
  function drawSky() {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, '#3a3577');
    sky.addColorStop(0.35, '#7d63a8');
    sky.addColorStop(0.65, '#e08a86');
    sky.addColorStop(0.85, '#f9b071');
    sky.addColorStop(1, '#ffd38a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const sunX = W * 0.8;
    const sunY = GROUND - 175;
    const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 360);
    glow.addColorStop(0, 'rgba(255,240,190,0.95)');
    glow.addColorStop(0.12, 'rgba(255,210,130,0.6)');
    glow.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff3cf';
    circle(sunX, sunY, 34);
    ctx.fill();
  }

  // ---------- Fidelity: the world goes wireframe → greyscale mid-fi → colour, Research → Design → Ship ----------
  const PAPER = '#f3f0e8';
  const INK = '#2b2a30';
  let wire = false; // while true, the scenery functions draw outlined wireframes on paper
  function wireShape(dashed) {
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    if (dashed) ctx.setLineDash([7, 6]);
    ctx.stroke();
    if (dashed) ctx.setLineDash([]);
  }

  function drawClouds() {
    const off = cam.x * 0.04;
    for (let idx = 0; idx < 7; idx++) {
      const span = 1700;
      let x = ((idx * 260 + rnd(idx) * 200 - off) % span + span) % span - 200;
      const y = 70 + rnd(idx + 9) * Math.max(170, GROUND - 450);
      const size = 70 + rnd(idx + 3) * 90;
      ctx.fillStyle = 'rgba(255, 200, 190, 0.28)';
      ctx.beginPath();
      ctx.ellipse(x, y, size, size * 0.22, 0, 0, Math.PI * 2);
      ctx.ellipse(x + size * 0.45, y - size * 0.08, size * 0.6, size * 0.2, 0, 0, Math.PI * 2);
      if (wire) wireShape(true);
      else ctx.fill();
    }
  }

  function ridge(x, seed, amp) {
    return amp * (0.62 * (1 - Math.abs(Math.sin(x * 0.0042 + seed))) + 0.24 * Math.sin(x * 0.012 + seed * 3) + 0.14 * Math.sin(x * 0.031 + seed * 5));
  }
  function drawRange(factor, base, amp, seed, top, bottom) {
    const off = cam.x * factor;
    ctx.beginPath();
    ctx.moveTo(-40, H);
    for (let sx = -40; sx <= W + 40; sx += 8) ctx.lineTo(sx, base - ridge(sx + off, seed, amp));
    ctx.lineTo(W + 40, H);
    ctx.closePath();
    if (wire) {
      wireShape();
      return;
    }
    const grad = ctx.createLinearGradient(0, base - amp, 0, base + 60);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  function pine(x, base, h, color, lit) {
    if (wire) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      line(x, base, x, base - h * 0.16);
      for (let tier = 0; tier < 4; tier++) {
        const ty = base - h * 0.12 - tier * h * 0.17;
        const tw = h * 0.44 * (1 - tier * 0.2);
        poly([x - tw / 2, ty, x, ty - h * 0.38, x + tw / 2, ty]);
        wireShape();
      }
      return;
    }
    ctx.fillStyle = '#2b2018';
    ctx.fillRect(x - h * 0.025, base - h * 0.16, h * 0.05, h * 0.16);
    for (let tier = 0; tier < 4; tier++) {
      const ty = base - h * 0.12 - tier * h * 0.17;
      const tw = h * 0.44 * (1 - tier * 0.2);
      ctx.fillStyle = color;
      poly([x - tw / 2, ty, x, ty - h * 0.38, x + tw / 2, ty]);
      ctx.fill();
      ctx.fillStyle = lit;
      poly([x, ty - h * 0.38, x + tw / 2, ty, x + tw * 0.12, ty]);
      ctx.fill();
    }
  }
  function treeLayer(factor, spacing, base, hMin, hVar, color, lit, seed, skip) {
    const off = cam.x * factor;
    const first = Math.floor((off - 160) / spacing);
    for (let idx = first; idx < first + Math.ceil((W + 400) / spacing) + 2; idx++) {
      if (rnd(idx * 3 + seed) < skip) continue;
      const sx = idx * spacing + rnd(idx + seed) * spacing * 0.7 - off;
      pine(sx, base + rnd(idx + seed * 7) * 12, hMin + rnd(idx * 7 + seed) * hVar, color, lit);
    }
  }

  function drawGround() {
    if (wire) {
      drawWireGround();
      return;
    }
    // grassy verge behind the track
    const off = cam.x * 0.9;
    ctx.fillStyle = '#56722d';
    ctx.fillRect(-40, GROUND - 34, W + 80, 30);
    for (let idx = Math.floor((off - 100) / 70); idx < Math.floor((off + W + 100) / 70); idx++) {
      const sx = idx * 70 - off + rnd(idx) * 40;
      const size = 14 + rnd(idx + 5) * 22;
      ctx.fillStyle = rnd(idx + 2) > 0.5 ? '#4b6a28' : '#6a8a35';
      ctx.beginPath();
      ctx.ellipse(sx, GROUND - 30, size, size * 0.6, 0, Math.PI, 0);
      ctx.fill();
    }

    // dirt track
    const dirt = ctx.createLinearGradient(0, GROUND - 16, 0, H);
    dirt.addColorStop(0, '#d29457');
    dirt.addColorStop(0.35, '#b47640');
    dirt.addColorStop(1, '#7c4c28');
    ctx.fillStyle = dirt;
    ctx.fillRect(-40, GROUND - 14, W + 80, H - GROUND + 60);
    ctx.fillStyle = 'rgba(255, 220, 160, 0.35)';
    ctx.fillRect(-40, GROUND - 14, W + 80, 3);

    // ruts and pebbles
    const offset = cam.x;
    for (let idx = Math.floor((offset - 100) / 60); idx < Math.floor((offset + W + 100) / 60); idx++) {
      const sx = idx * 60 - offset;
      ctx.strokeStyle = 'rgba(90, 52, 24, 0.45)';
      ctx.lineWidth = 3;
      line(sx + rnd(idx) * 30, GROUND + 10 + rnd(idx + 1) * 6, sx + 30 + rnd(idx) * 30, GROUND + 10 + rnd(idx + 1) * 6);
      line(sx + rnd(idx + 4) * 40, GROUND + 44 + rnd(idx + 2) * 20, sx + 40 + rnd(idx + 4) * 40, GROUND + 44 + rnd(idx + 2) * 20);
      ctx.fillStyle = rnd(idx + 8) > 0.5 ? '#9a7d66' : '#6e5442';
      ctx.beginPath();
      ctx.ellipse(sx + rnd(idx + 11) * 60, GROUND + 20 + rnd(idx + 12) * 80, 3 + rnd(idx + 13) * 4, 2 + rnd(idx + 13) * 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawWireGround() {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    // verge bushes as bumps, then the track edges
    const off = cam.x * 0.9;
    for (let idx = Math.floor((off - 100) / 70); idx < Math.floor((off + W + 100) / 70); idx++) {
      const sx = idx * 70 - off + rnd(idx) * 40;
      const size = 14 + rnd(idx + 5) * 22;
      ctx.beginPath();
      ctx.ellipse(sx, GROUND - 30, size, size * 0.6, 0, Math.PI, 0);
      ctx.stroke();
    }
    ctx.fillStyle = PAPER;
    ctx.fillRect(-40, GROUND - 30, W + 80, 60);
    line(-40, GROUND - 30, W + 40, GROUND - 30);
    line(-40, GROUND - 14, W + 40, GROUND - 14);
    ctx.setLineDash([18, 14]);
    ctx.lineDashOffset = cam.x;
    ctx.lineWidth = 1.5;
    line(-40, GROUND + 24, W + 40, GROUND + 24);
    line(-40, GROUND + 60, W + 40, GROUND + 60);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }

  // Red-pen notes scribbled on the wireframe
  const NOTES = ['TODO: add colour 🎨', 'mountains_v1', 'trees = placeholder', 'sky: gradient TBD', 'needs more delight?'];
  function drawAnnotations() {
    const factor = 0.3;
    const spacing = 560;
    const off = cam.x * factor;
    const first = Math.floor((off - 300) / spacing);
    ctx.fillStyle = '#d6336c';
    ctx.strokeStyle = '#d6336c';
    ctx.lineWidth = 2;
    ctx.font = "400 26px 'Kaushan Script', cursive";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let idx = first; idx < first + Math.ceil((W + 600) / spacing) + 1; idx++) {
      const sx = idx * spacing + 200 - off;
      const sy = GROUND - 250 - rnd(idx + 70) * 110;
      ctx.fillText(NOTES[((idx % NOTES.length) + NOTES.length) % NOTES.length], sx, sy);
      // a hand-drawn arrow pointing at the scenery
      ctx.beginPath();
      ctx.moveTo(sx + 10, sy + 18);
      ctx.quadraticCurveTo(sx + 40, sy + 40, sx + 30, sy + 70);
      ctx.stroke();
      line(sx + 30, sy + 70, sx + 22, sy + 60);
      line(sx + 30, sy + 70, sx + 38, sy + 61);
    }
  }

  // Overlay that turns the painted scenery back into a wireframe; `alpha` 1 = pure wireframe.
  function drawWireLayer(alpha) {
    ctx.save();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(60, 110, 180, 0.16)';
    ctx.lineWidth = 1;
    const gridOff = (cam.x * 0.06) % 40;
    for (let gx = -gridOff; gx < W; gx += 40) line(gx, 0, gx, H);
    for (let gy = 0; gy < H; gy += 40) line(0, gy, W, gy);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    wire = true;
    // the sun as an image placeholder: a box with a cross
    const sunX = W * 0.8;
    const sunY = GROUND - 175;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(sunX - 34, sunY - 34, 68, 68);
    line(sunX - 34, sunY - 34, sunX + 34, sunY + 34);
    line(sunX + 34, sunY - 34, sunX - 34, sunY + 34);
    drawClouds();
    drawRange(0.06, GROUND - 150, 170, 1.3);
    drawRange(0.15, GROUND - 95, 120, 4.1);
    drawRange(0.3, GROUND - 40, 60, 7.7);
    treeLayer(0.4, 46, GROUND - 36, 60, 50, '', '', 11, 0.15);
    treeLayer(0.65, 150, GROUND - 26, 120, 90, '', '', 23, 0.4);
    drawBillboards();
    drawGround();
    drawAnnotations();
    wire = false;
    ctx.restore();
  }

  // Pulls the colour out of everything drawn so far; `amount` 1 = full greyscale.
  function desaturate(amount) {
    ctx.save();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalCompositeOperation = 'saturation';
    ctx.globalAlpha = amount;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawRock(x, base, w, h, seed) {
    ctx.beginPath();
    ctx.moveTo(x - w / 2, base);
    ctx.quadraticCurveTo(x - w * 0.55, base - h * 0.7, x - w * 0.15 + rnd(seed) * 8, base - h);
    ctx.quadraticCurveTo(x + w * 0.3, base - h * 1.05, x + w * 0.5, base - h * 0.4);
    ctx.lineTo(x + w / 2, base);
    ctx.closePath();
    if (wire) {
      wireShape();
      return;
    }
    const grad = ctx.createLinearGradient(x - w / 2, base - h, x + w / 2, base);
    grad.addColorStop(0, '#a49b97');
    grad.addColorStop(0.55, '#7a716f');
    grad.addColorStop(1, '#4b4442');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 240, 220, 0.25)';
    ctx.beginPath();
    ctx.ellipse(x - w * 0.12, base - h * 0.78, w * 0.18, h * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(x, base, w * 0.58, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawObstacle(obs) {
    const sx = obs.x - cam.x;
    if (sx < -200 || sx > W + 200) return;
    const base = GROUND + 2;
    if (obs.tag) drawTag(sx - obs.w * 0.15, base - obs.h - 8, obs.tag, obs.hit);
    if (obs.type === 'mound') {
      const grad = ctx.createLinearGradient(0, base - obs.h * 1.2, 0, base);
      grad.addColorStop(0, '#d9995a');
      grad.addColorStop(1, '#94592c');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sx - obs.w * 0.75, base);
      ctx.bezierCurveTo(sx - obs.w * 0.35, base - obs.h * 1.25, sx + obs.w * 0.2, base - obs.h * 1.3, sx + obs.w * 0.7, base);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 225, 170, 0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx - obs.w * 0.5, base - obs.h * 0.6);
      ctx.quadraticCurveTo(sx - obs.w * 0.1, base - obs.h * 1.0, sx + obs.w * 0.25, base - obs.h * 0.8);
      ctx.stroke();
      ctx.fillStyle = '#6a8a35';
      for (let tuft = 0; tuft < 3; tuft++) {
        const tx = sx - obs.w * 0.3 + tuft * obs.w * 0.28;
        poly([tx - 6, base - obs.h * 0.55, tx, base - obs.h * 0.95, tx + 2, base - obs.h * 0.55, tx + 8, base - obs.h * 0.85, tx + 8, base - obs.h * 0.5]);
        ctx.fill();
      }
    } else if (obs.type === 'rock') {
      drawRock(sx, base, obs.w, obs.h, obs.x);
      drawRock(sx + obs.w * 0.45, base, obs.w * 0.45, obs.h * 0.5, obs.x + 3);
    } else {
      const top = base - obs.h;
      const grad = ctx.createLinearGradient(0, top, 0, base);
      grad.addColorStop(0, '#9b6a3e');
      grad.addColorStop(1, '#5c3a1e');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sx - obs.w / 2, top);
      ctx.lineTo(sx + obs.w / 2, top);
      ctx.arc(sx + obs.w / 2, top + obs.h / 2, obs.h / 2, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(sx - obs.w / 2, base);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d9ad74';
      ctx.beginPath();
      ctx.ellipse(sx + obs.w / 2, top + obs.h / 2, obs.h * 0.32, obs.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a7774a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(sx + obs.w / 2, top + obs.h / 2, obs.h * 0.16, obs.h * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(40, 20, 8, 0.5)';
      line(sx - obs.w * 0.35, top + obs.h * 0.35, sx + obs.w * 0.2, top + obs.h * 0.35);
      line(sx - obs.w * 0.2, top + obs.h * 0.7, sx + obs.w * 0.35, top + obs.h * 0.7);
    }
    if (obs.decor) drawDecor(obs, sx, base);
  }

  // A small staked sign that names the obstacle; it tilts over once the rider crashes into it.
  function drawTag(x, bottom, lines, knocked) {
    ctx.save();
    ctx.translate(x, bottom + 30);
    if (knocked) ctx.rotate(-0.5);
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(-2, -72, 4, 72);
    ctx.font = '800 13px Poppins, sans-serif';
    const width = Math.max(...lines.map((text) => ctx.measureText(text).width)) + 18;
    const height = lines.length * 15 + 10;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-width / 2 + 3, -72 - height + 3, width, height);
    ctx.fillStyle = '#fffdf5';
    ctx.fillRect(-width / 2, -72 - height, width, height);
    ctx.fillStyle = '#e12a2a';
    ctx.fillRect(-width / 2, -72 - height, width, 4);
    ctx.fillStyle = '#1d1a24';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((text, idx) => ctx.fillText(text, 0, -72 - height + 13 + idx * 15));
    ctx.restore();
  }

  function drawDecor(obs, sx, base) {
    const top = base - obs.h;
    if (obs.decor === '404') {
      ctx.save();
      ctx.translate(sx - 4, top + obs.h * 0.52);
      ctx.rotate(-0.08);
      ctx.font = '800 20px Poppins, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText('404', 0, 0);
      ctx.restore();
    } else if (obs.decor === 'notes') {
      const colors = ['#ffe066', '#ff8fc7', '#7fd3ff', '#9cf29c'];
      for (let idx = 0; idx < 4; idx++) {
        ctx.save();
        ctx.translate(sx - obs.w * 0.38 + idx * obs.w * 0.24, top + 2 + (idx % 2) * 4);
        ctx.rotate((rnd(idx + obs.x) - 0.5) * 0.5);
        ctx.fillStyle = colors[idx];
        ctx.fillRect(-9, -9, 18, 18);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(-6, -3, 12, 1.5);
        ctx.fillRect(-6, 2, 9, 1.5);
        ctx.restore();
      }
    } else if (obs.decor === 'bug') {
      // a cartoon bug sitting on the boulder
      const bx = sx - 4;
      const by = top + 6;
      ctx.strokeStyle = '#141014';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        for (let leg = 0; leg < 3; leg++) line(bx + side * 8, by - 2 + leg * 5, bx + side * 15, by + 1 + leg * 6);
        line(bx + side * 3, by - 14, bx + side * 7, by - 22);
      }
      ctx.fillStyle = '#e12a2a';
      ctx.beginPath();
      ctx.ellipse(bx, by, 11, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141014';
      circle(bx, by - 13, 6);
      ctx.fill();
      ctx.fillRect(bx - 0.75, by - 11, 1.5, 24);
      for (const [dx, dy] of [[-5, -3], [5, -3], [-5, 5], [5, 5]]) {
        circle(bx + dx, by + dy, 2.4);
        ctx.fill();
      }
    }
  }

  // ---------- Roadside UX billboards ----------
  const BILLBOARDS = [
    { text: ['USERS', 'FIRST'], icon: '❤️' },
    { text: ['TEST IT WITH', 'REAL PEOPLE'], icon: '🔍' },
    { text: ['LESS,', 'BUT BETTER'], icon: '✏️' },
    { text: ['IS IT', 'ACCESSIBLE?'], icon: '♿' },
    { text: ['SHIP', 'IT!'], icon: '🚀' },
    { text: ['DELIGHT', 'IN DETAILS'], icon: '✨' }
  ];
  function drawBillboards() {
    const factor = 0.8;
    const spacing = 760;
    const off = cam.x * factor;
    const first = Math.floor((off - 400) / spacing);
    for (let idx = first; idx < first + Math.ceil((W + 800) / spacing) + 1; idx++) {
      if (idx < 1) continue; // keep the start of the ride clear
      const board = BILLBOARDS[idx % BILLBOARDS.length];
      const sx = idx * spacing + 260 - off;
      const bw = 230;
      const bh = 96;
      const postTop = GROUND - 40 - 60;
      if (wire) {
        // wireframe billboard: outlined board, image placeholder, copy in plain ink
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - bw * 0.3, postTop, 7, 64);
        ctx.strokeRect(sx + bw * 0.3 - 7, postTop, 7, 64);
        ctx.beginPath();
        ctx.rect(sx - bw / 2, postTop - bh, bw, bh);
        wireShape();
        const px = sx - bw / 2 + 12;
        const py = postTop - bh / 2 - 20;
        ctx.strokeRect(px, py, 40, 40);
        line(px, py, px + 40, py + 40);
        line(px + 40, py, px, py + 40);
        ctx.fillStyle = INK;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.font = '700 21px Poppins, sans-serif';
        board.text.forEach((text, row) => ctx.fillText(text, sx + 22, postTop - bh / 2 - 12 + row * 26));
        continue;
      }
      // posts
      ctx.fillStyle = '#4a3422';
      ctx.fillRect(sx - bw * 0.3, postTop, 7, 64);
      ctx.fillRect(sx + bw * 0.3 - 7, postTop, 7, 64);
      // board
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(sx - bw / 2 + 4, postTop - bh + 4, bw, bh);
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(sx - bw / 2, postTop - bh, bw, bh);
      ctx.strokeStyle = '#2a2433';
      ctx.lineWidth = 4;
      ctx.strokeRect(sx - bw / 2, postTop - bh, bw, bh);
      // sticky note in the corner
      ctx.save();
      ctx.translate(sx + bw / 2 - 14, postTop - bh + 12);
      ctx.rotate(0.2);
      ctx.fillStyle = ['#ffe066', '#ff8fc7', '#7fd3ff'][idx % 3];
      ctx.fillRect(-12, -12, 24, 24);
      ctx.restore();
      // icon + slogan
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = '30px sans-serif';
      ctx.fillText(board.icon, sx - bw / 2 + 32, postTop - bh / 2);
      ctx.fillStyle = '#1d1a24';
      ctx.font = '800 21px Poppins, sans-serif';
      board.text.forEach((text, line) => ctx.fillText(text, sx + 22, postTop - bh / 2 - 12 + line * 26));
    }
  }

  function drawGate() {
    if (!gate) return;
    const sx = gate.x - cam.x;
    if (sx < -500 || sx > W + 500) return;
    const base = GROUND - 18;
    const tall = 260;
    const half = 120;
    const cell = 11;

    // bunting from the right post
    ctx.strokeStyle = '#3a2a20';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx + half, base - tall + 60);
    ctx.quadraticCurveTo(sx + half + 140, base - tall + 130, sx + half + 300, base - tall + 80);
    ctx.stroke();
    const flagColors = ['#e12a2a', '#ffc61a', '#4fc3ff', '#7dff8a', '#ff7a3d'];
    for (let idx = 0; idx < 9; idx++) {
      const t = (idx + 0.5) / 9;
      const fx = lerp(sx + half, sx + half + 300, t);
      const fy = (1 - t) * (1 - t) * (base - tall + 60) + 2 * (1 - t) * t * (base - tall + 130) + t * t * (base - tall + 80);
      ctx.fillStyle = flagColors[idx % flagColors.length];
      poly([fx - 9, fy, fx + 9, fy, fx, fy + 20]);
      ctx.fill();
    }

    // checkered posts
    for (const px of [sx - half, sx + half]) {
      for (let row = 0; row * cell < tall; row++) {
        for (let col = 0; col < 2; col++) {
          ctx.fillStyle = (row + col) % 2 ? '#111' : '#f4f4f4';
          ctx.fillRect(px - cell + col * cell, base - tall + row * cell, cell, cell);
        }
      }
    }
    // banner
    ctx.fillStyle = '#2a2018';
    ctx.fillRect(sx - half - 16, base - tall - 8, half * 2 + 32, 58);
    ctx.fillStyle = '#f5c518';
    ctx.fillRect(sx - half - 12, base - tall - 4, half * 2 + 24, 50);
    ctx.fillStyle = '#18161e';
    ctx.font = 'italic 800 36px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LAUNCHED!', sx, base - tall + 22);

    // finish line across the track
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        ctx.fillStyle = (row + col) % 2 ? '#111' : '#f4f4f4';
        ctx.fillRect(sx - 18 + col * 12 + row * 3, GROUND - 12 + row * 12, 12, 12);
      }
    }
  }

  function drawForeground() {
    const factor = 1.3;
    const off = cam.x * factor;
    const spacing = 430;
    for (let idx = Math.floor((off - 300) / spacing); idx < Math.floor((off + W + 300) / spacing); idx++) {
      if (rnd(idx + 40) < 0.35) continue;
      const sx = idx * spacing + rnd(idx + 41) * 200 - off;
      const size = 70 + rnd(idx + 42) * 60;
      drawRock(sx, H + 24, size * 1.3, size, idx);
      if (wire) continue;
      ctx.fillStyle = '#6a8a35';
      for (let blade = 0; blade < 5; blade++) {
        const bx = sx + size * 0.6 + blade * 7;
        poly([bx, H, bx + 3, H - 26 - rnd(idx + blade) * 18, bx + 6, H]);
        ctx.fill();
      }
    }
  }

  // ---------- Drawing: rider ----------
  function drawSpeedLines(sx, groundY) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let idx = 0; idx < 3; idx++) {
      ctx.beginPath();
      ctx.arc(sx - BIKE_WIDTH * 0.45 - idx * 16, groundY - 50 - idx * 6, 34 + idx * 10, Math.PI * 0.75, Math.PI * 1.12);
      ctx.stroke();
    }
  }

  function drawRiderBike(alpha) {
    if (alpha <= 0) return;
    const sx = bike.x - cam.x;
    const moving = state === 'play' || state === 'finishing';
    const bob = !bike.air && moving && bike.speed > 30 ? Math.sin(clock * 28) * 1.2 : 0;
    const bottom = GROUND + 3 - bike.y + bob;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(30, 15, 5, 0.35)';
    ctx.beginPath();
    ctx.ellipse(sx, GROUND + 4, BIKE_WIDTH * 0.42 - Math.min(40, bike.y / 5), 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (bike.air) drawSpeedLines(sx, bottom);
    const name = bike.air ? 'jump' : 'ride';
    drawSprite(name, sx, bottom, BIKE_WIDTH / SPRITES[name].w, alpha, bike.angle, 0.3);
  }

  // Victory: the camera cuts to close-ups of the real artwork — off the bike with the helmet, then the cheer.
  function drawCloseups() {
    if (state !== 'victory') return;
    const appear = ease(span(vt, 0.6, 1.5));
    if (appear <= 0) return;
    const swap = ease(span(vt, 2.6, 3.1));
    const drift = 1 + 0.06 * ease(span(vt, 0.6, 8));
    const { cx, height } = closeupLayout();
    const standScale = (height / SPRITES.stand.h) * drift * (0.9 + 0.1 * appear);
    const cheerScale = (height / SPRITES.cheer.h) * drift * (0.94 + 0.06 * swap);
    drawSprite('stand', cx, H + 6, standScale, appear * (1 - swap));
    drawSprite('cheer', cx, H + 6, cheerScale, swap);
  }

  // ---------- Drawing: effects ----------
  function drawFireworks() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const rocket of rockets) {
      ctx.strokeStyle = rocket.color;
      ctx.lineWidth = 2.5;
      line(rocket.x, rocket.y, rocket.x - rocket.vx * 0.05, rocket.y - rocket.vy * 0.05);
    }
    for (const spark of sparks) {
      const alpha = 1 - spark.age / spark.life;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = spark.color;
      ctx.lineWidth = 2.2;
      line(spark.x, spark.y, spark.x - spark.vx * 0.05, spark.y - spark.vy * 0.05);
      if (Math.random() < 0.1) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(spark.x - 1, spark.y - 1, 2, 2);
      }
    }
    ctx.restore();
  }

  function drawConfetti() {
    for (const piece of confetti) {
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rot);
      ctx.scale(1, Math.cos(clock * 6 + piece.phase));
      ctx.fillStyle = piece.color;
      ctx.fillRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
      ctx.restore();
    }
  }

  function drawDust() {
    for (const puff of dust) {
      const alpha = 0.5 * (1 - puff.age / puff.life);
      ctx.fillStyle = `rgba(214, 170, 120, ${alpha})`;
      circle(puff.x - cam.x, puff.y, puff.size);
      ctx.fill();
    }
  }

  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pop of popups) {
      const alpha = 1 - pop.age;
      const scale = 0.6 + Math.min(1, pop.age * 6) * 0.4;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x - cam.x, pop.y - pop.age * 70);
      ctx.scale(scale, scale);
      ctx.font = 'italic 800 38px Poppins, sans-serif';
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#17151f';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  function drawVignette() {
    const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(10,5,25,0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------- Render ----------
  function render() {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawSky();
    drawFireworks();

    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    // victory camera push-in on the stopped bike, under the close-up cut
    if (state === 'victory') {
      const t = ease(span(vt, 0.4, 1.8));
      if (t > 0) {
        const focus = { x: bike.x - cam.x, y: GROUND - 90 };
        const zoom = 1 + 0.8 * t;
        ctx.translate(lerp(focus.x, closeupLayout().cx, t), lerp(focus.y, H - 250, t));
        ctx.scale(zoom, zoom);
        ctx.translate(-focus.x, -focus.y);
      }
    }

    drawClouds();
    drawRange(0.06, GROUND - 150, 170, 1.3, '#7563a6', '#b493bf');
    drawRange(0.15, GROUND - 95, 120, 4.1, '#4c4880', '#6a628f');
    drawRange(0.3, GROUND - 40, 60, 7.7, '#3c4f4e', '#2f3f37');
    treeLayer(0.4, 46, GROUND - 36, 60, 50, '#24392f', '#2f4a36', 11, 0.15);
    treeLayer(0.65, 150, GROUND - 26, 120, 90, '#2b5232', '#4a7a3a', 23, 0.4);
    drawBillboards();
    drawGround();

    // the scenery's design fidelity follows the ride; rider, obstacles and gate stay in colour
    const fid = fidelity();
    if (fid.desat > 0) desaturate(fid.desat);
    if (fid.wire > 0) drawWireLayer(fid.wire);

    if (state !== 'title') {
      drawGate();
      for (const obs of obstacles) drawObstacle(obs);

      drawRiderBike(state === 'victory' ? 1 - ease(span(vt, 0.6, 1.5)) : 1);
      drawDust();
      drawPopups();
    }
    drawForeground();
    if (fid.wire > 0) {
      ctx.save();
      ctx.globalAlpha = fid.wire;
      wire = true;
      drawForeground();
      wire = false;
      ctx.restore();
    }
    ctx.restore();

    drawCloseups();

    drawConfetti();
    drawVignette();
  }

  // 0 at the start line, 0.7 when the finish gate appears, 1 at the gate
  function rideProgress() {
    if (state === 'title' || state === 'victory') return 1;
    if (gate) return 0.7 + 0.3 * clamp((bike.x - gate.spawnBikeX) / (gate.x - gate.spawnBikeX), 0, 1);
    return Math.min(playTime / GATE_AT, 1) * 0.7;
  }
  // Research = wireframe, Design = it fills in and goes greyscale → colour, Ship = full colour
  function fidelity() {
    if (state === 'title' || state === 'victory') return { wire: 0, desat: 0 };
    const progress = rideProgress();
    return {
      wire: 1 - ease(span(progress, 0.18, 0.45)),
      desat: 1 - ease(span(progress, 0.45, 0.85))
    };
  }

  const PHASES = [
    { until: 0.3, text: '✏️ Research · Wireframes' },
    { until: 0.7, text: '🎨 Design · Mid-fi → Hi-fi' },
    { until: Infinity, text: '🚀 Ship · Polished' }
  ];
  let phaseIdx = -1;
  function updateHud() {
    if (state === 'title') return;
    const secs = Math.floor(playTime);
    ui.timer.textContent = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    const progress = rideProgress();
    ui.progBike.style.left = `${progress * 100}%`;
    ui.progFill.style.width = `${progress * 100}%`;

    const idx = PHASES.findIndex((phase) => progress < phase.until);
    if (idx !== phaseIdx && state !== 'victory') {
      phaseIdx = idx;
      ui.phase.textContent = PHASES[idx].text;
      ui.phase.classList.remove('pop');
      void ui.phase.offsetWidth; // restart the pop animation
      ui.phase.classList.add('pop');
      ui.stageLabels.forEach((label, labelIdx) => label.classList.toggle('active', labelIdx === idx));
      if (idx > 0) tone(520 + idx * 140, 0, 0.18, 'triangle', 0.06);
    }
  }

  // ---------- Loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused && !helpOpen) update(dt);
    render();
    updateHud();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- How to play ----------
  let helpOpen = false;
  let startAfterHelp = false;
  function helpSeen() {
    try {
      return localStorage.getItem('bikerHelpSeen') === '1';
    } catch (err) {
      return true; // storage blocked: don't force the panel every time
    }
  }
  function openHelp(startAfter) {
    helpOpen = true;
    startAfterHelp = startAfter;
    ui.helpCloseBtn.textContent = startAfter ? "Let's ride!" : 'Got it!';
    ui.help.classList.add('show');
    if (audio.ctx) audio.ctx.suspend();
    try {
      localStorage.setItem('bikerHelpSeen', '1');
    } catch (err) {
      // private mode: fine, the panel just shows again next time
    }
    ui.helpCloseBtn.focus({ preventScroll: true });
  }
  function closeHelp() {
    if (!helpOpen) return;
    helpOpen = false;
    ui.help.classList.remove('show');
    ui.helpCloseBtn.blur();
    if (startAfterHelp) {
      startAfterHelp = false;
      startGame();
    } else if (audio.ctx && !paused) {
      audio.ctx.resume();
    }
  }
  function requestStart() {
    if (state !== 'title') return;
    if (!helpSeen()) openHelp(true);
    else startGame();
  }

  // ---------- Full screen (Android / desktop; iPhone Safari has no API for it) ----------
  const fsTarget = document.documentElement;
  const canFullscreen = Boolean(fsTarget.requestFullscreen || fsTarget.webkitRequestFullscreen);
  root.classList.toggle('no-fs', !canFullscreen);
  function toggleFullscreen() {
    const active = document.fullscreenElement || document.webkitFullscreenElement;
    if (active) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    const request = fsTarget.requestFullscreen || fsTarget.webkitRequestFullscreen;
    Promise.resolve(request.call(fsTarget))
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
      .catch(() => {});
  }

  // ---------- Input ----------
  function press() {
    if (paused || helpOpen) return;
    if (state === 'title') requestStart();
    else jump();
  }
  window.addEventListener('keydown', (event) => {
    // only a real game key switches to keyboard wording (not volume keys and the like)
    if (['Space', 'ArrowUp', 'KeyW'].includes(event.code)) root.classList.remove('touch');
    if (helpOpen) {
      if (['Escape', 'Enter', 'Space', 'KeyH'].includes(event.code)) {
        event.preventDefault();
        closeHelp();
      }
      return;
    }
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault();
      if (event.repeat) return;
      press();
    } else if (event.code === 'Enter' && state === 'title') {
      event.preventDefault();
      requestStart();
    } else if (event.code === 'KeyH' || event.key === '?') {
      openHelp(false);
    } else if (event.code === 'KeyP' || event.code === 'Escape') {
      setPaused(!paused);
    } else if (event.code === 'KeyM') {
      toggleMute();
    }
  });
  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') root.classList.add('touch');
    if (event.target.closest('button, .help-panel')) return;
    if (event.pointerType === 'touch') event.preventDefault(); // no ghost clicks or zoom
    if (state === 'title') return; // title starts from the PLAY button
    press();
  });
  // pointerdown (not click) so the jump fires the instant the thumb lands
  ui.jumpBtn.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    ui.jumpBtn.classList.add('pressed');
    press();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) =>
    ui.jumpBtn.addEventListener(type, () => ui.jumpBtn.classList.remove('pressed'))
  );
  ui.help.addEventListener('click', (event) => {
    if (event.target === ui.help) closeHelp(); // tap outside the panel
  });

  function toggleMute() {
    audio.muted = !audio.muted;
    ui.muteBtn.classList.toggle('muted', audio.muted);
    if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.8;
  }

  ui.playBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    requestStart();
  });
  ui.titleHelpBtn.addEventListener('click', () => openHelp(false));
  ui.helpBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    openHelp(false);
  });
  ui.helpCloseBtn.addEventListener('click', closeHelp);
  ui.surveyButtons.forEach((button) => button.addEventListener('click', () => answerSurvey(button)));
  ui.fsButtons.forEach((button) => button.addEventListener('click', (event) => {
    event.currentTarget.blur();
    toggleFullscreen();
  }));
  ui.replayBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    startGame();
  });
  ui.pauseBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    setPaused(!paused);
  });
  ui.resumeBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    setPaused(false);
  });
  ui.muteBtn.addEventListener('click', (event) => {
    event.currentTarget.blur();
    toggleMute();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });

  // split the birthday text into letters for the pop-in animation
  for (const node of ui.bday.querySelectorAll('[data-split]')) {
    const text = node.textContent;
    node.textContent = '';
    [...text].forEach((char, idx) => {
      const letter = document.createElement('span');
      letter.className = 'ch';
      letter.style.setProperty('--i', idx);
      letter.textContent = char === ' ' ? ' ' : char;
      node.appendChild(letter);
    });
  }

  // debug hook for automated checks: ?t=victory jumps straight to the finish
  if (new URLSearchParams(location.search).get('t') === 'victory') {
    startGame();
    state = 'play';
    playTime = 6;
    gate = { x: bike.x + 10, spawnBikeX: bike.x - 100 };
    cam.x = bike.x - RIDER_SCREEN_X;
  }
})();
