# Retro Radio — GitHub Pages edition

This version is prepared for free static hosting on GitHub Pages.

## Publish

1. Create a GitHub repository, for example `retro-radio`.
2. Upload **the contents of this folder** to the repository root (not the enclosing ZIP/folder).
3. Open **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**.
5. Select branch `main` and folder `/ (root)`, then Save.
6. Wait for deployment. Your site will be at:
   `https://YOUR-USERNAME.github.io/retro-radio/`

## Hosting differences

GitHub Pages cannot run `server.js`. This Pages edition detects the `github.io` hostname and:
- Fetches station listings directly from the public Radio Browser API.
- Plays station stream URLs directly in the browser.
- Skips the Node-only `/api/stations`, `/api/click` and `/stream` proxy routes.

This means the station API and each individual radio stream must allow browser access / playback. Some stations may fail because of their own server restrictions, mixed-content URLs, expired streams, or regional availability. The app should still be able to play stations whose streams work directly in the browser.

## Local Node server

The original `server.js` is retained in the source ZIP separately only if you want to run the full proxy locally. GitHub Pages does not execute it.

## Files

- `index.html` — app markup
- `style.css` — responsive styling including mobile portrait and landscape
- `app.js` — radio UI and playback logic
- `.nojekyll` — tells GitHub Pages not to apply Jekyll processing

No API key is required for Radio Browser.
