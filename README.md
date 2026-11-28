# Display Board desktop

Electron shell around the board. Bundled files, auto-update from GitHub Releases.

## One-time setup
1. Create a **public** GitHub repo, push this folder to it.
2. In `electron-builder.yml` replace `YOUR_GITHUB_USER` (and `repo` if you named it differently).
3. Replace `build/icon.png` (1024x1024 PNG) with real art. The current one is a placeholder.
4. `npm install`, then `npm start` to run it locally.

## Shipping an update
1. Bump `"version"` in `package.json`.
2. `git commit -am "1.0.1" && git tag v1.0.1 && git push --tags`
3. GitHub Actions builds Mac + Windows and publishes the release. Installed apps check on launch and every 4 hours, download in the background, and show a Restart banner.

If you change anything in `app/` (the site files), that is also a release. Keep `app/` in sync with what you deploy to the website.

## Signing secrets (repo Settings > Secrets > Actions)
Mac (required, or Mac auto-update will not work):
`MAC_CERT_P12_BASE64` (Developer ID Application cert exported as .p12, base64), `MAC_CERT_PASSWORD`,
`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

Windows: unsigned works and auto-updates, but SmartScreen warns on installs. Add Azure Trusted Signing or a cert later.

`npm run dist:unsigned` makes local test builds. Unsigned Mac builds may be blocked on Apple Silicon and cannot self-update.

## Standalone: no Worker
The desktop app never contacts your Cloudflare Worker.
- **Setup/layout:** one file, `board-state.json`, in the app's data folder (per OS user). The previous save is kept as `.bak`. Move a setup between computers with Board > Export Setup / Import Setup.
- **Stocks, heatmap, hover charts:** fetched from Yahoo by the app (`src/yahoo.js`). Unofficial, so it can break or rate-limit. No market cap or 3-month average volume (shown as `--`).
- **Outlook calendar:** direct Microsoft sign-in (`src/outlook.js`), refresh token encrypted with the OS keychain. Needs your Azure client ID in `src/config.js` (steps are in that file).
- **Gym:** Garmin sync is gone; tap days to mark them.
- **Weather:** unchanged (Open-Meteo, city search).
- The website build still works with the Worker; the same `app/` files switch behaviour on `window.dbDesktop`.

## Do not break
- The origin `app://board` (in `src/main.js`). localStorage holds the login session; changing the origin logs everyone out.
- Keep new state fields additive; loading merges the saved file onto the defaults, so older files keep working.
