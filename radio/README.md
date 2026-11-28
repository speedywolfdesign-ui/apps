# 📻 Retro Radio

A **fully working** hardware-style web radio in a minimalist industrial design
(matte white/light-grey body, charcoal display, black type, orange/red accent,
tactile round controls, fine borders — no wood, no heavy gradients, no glowing
LEDs, no decorative skeuomorphism). Every button, knob, preset, slider and
indicator is functional.

**Station source** — the free [Radio Browser](https://api.radio-browser.info/) API
(no key required), exactly:

```
https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true
```

That returns 10 live, non-broken Indian stations. The app can also fall back to
Radio Browser's other public mirrors if the primary is unreachable.

## Run it

Zero dependencies. Node **18+**.

```bash
cd retro-radio
npm start          # or: node server.js
# → open http://localhost:8787
```

Set a custom port with `PORT=3000 npm start`.

Press **POWER**, then pick a station / preset. That's it.

> Opening `index.html` directly with `file://` will render the UI but cannot proxy
> audio or the API reliably. Use `npm start` for full functionality.

## What actually works

**Transport**
- **POWER** on/off (restores last station + power state; `P`)
- **PLAY / PAUSE** (`Space`)
- **STOP** (clears the stream)
- **PREV / NEXT** station (`←` / `→`)
- **RANDOM** station
- **SCAN** re-loads stations from the API
- auto-advance to the next station on `SIGNAL LOST`

**Volume**
- **Volume knob** (drag, or focus + arrow keys)
- **Volume slider**
- **− / +** volume buttons (`↑` / `↓`)
- **MUTE** toggle (`M`)
- volume % shown on the LED, persisted

**Tuning**
- **Tuning knob** — drag (rotary), focus + `←/→/↑/↓`, mouse-wheel, or `←/→`
- **PREV / NEXT**
- **10 numbered PRESETS** (lit lamp shows active preset)
- **station list** — click / `Enter` to tune; live **filter** search
- channel readout `CH nn / nn`, tuning-knob position, `ON AIR` badge

**Display**
- amber LED: station name (scrolling marquee), country · language · codec ·
  bitrate · votes · tags
- status: `POWERED OFF / READY / SCANNING / TUNING / PLAYING / PAUSED / STOPPED /
  BUFFERING / SIGNAL LOST / NO SIGNAL`
- channel, live clock, elapsed listening time, volume, sleep countdown, mode
- animated equalizer + VU meters (active while playing)
- `FM` / `LIVE` / `STEREO` lamps, power LED

**Sleep timer** — OFF / 5 / 15 / 30 / 60 min; powers playback down + `SLEEP mm:ss`.

**Persistence** — volume, mute, last station, power state in `localStorage`.

**Keyboard** — `Space` play · `←`/`→` tune · `↑`/`↓` volume · `M` mute · `P` power.

## How it's integrated

`server.js` is a tiny zero-dependency Node server:

- **`GET /api/stations`** → proxies `…/json/stations/bycountrycodeexact/IN?limit=10&hidebroken=true`
  with a proper `User-Agent`, trying several Radio Browser mirrors in order.
- **`GET /stream?url=…`** → pipes any `http(s)` audio stream through the server,
  adding `Access-Control-Allow-Origin: *`, passing through `Content-Type` and
  `icy-*` headers. This makes streams play reliably (CORS + mixed-content safe).
- **`POST /api/click/:uuid`** → reports a playback "click" back to Radio Browser.
- serves the retro static frontend.

## Files

- `index.html` — retro markup
- `style.css` — minimalist industrial theme; knobs, VU, marquee; **mobile landscape** two-column layout; responsive
- `app.js` — all interface logic (no framework)
- `server.js` — static + API proxy + stream proxy (no dependencies)
- `package.json`
