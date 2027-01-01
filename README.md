# Craterfall

A turn-based artillery game for the web and iOS, with 391 weapons across 39 packs. Play it at [craterfall.tido.site](https://craterfall.tido.site).

- **Online**: create a room and share the link (`/?room=ABCD`) or the 4-letter code. No login. Refreshing or switching tabs resumes your seat.
- **1 Player vs CPU**: difficulty 1–10.
- **2 Player Pass & Play** on one device.
- **Target Practice**: every weapon in the selected packs, searchable by name, type, or pack, with a Reset Terrain button.

Each match is 10 volleys. Players take turns drafting 10 weapons each from a stock of 20 drawn from the selected packs, or use Quick Start. Hits score points, self-hits cost points, and the highest score wins. Tanks get 4 moves per match.

Controls: drag on the battlefield to aim, or use the console: drag the angle dial and the power gauge. Keyboard: `←`/`→` angle, `↑`/`↓` power (hold Shift for 5), `,`/`.` move, `A`/`Z` weapon, `Space` fire, `W` loadout, `I` weapon details, `M` mute, `O` overview camera, `Esc` or `P` menu.

## Arsenal

- **Main (30 packs, 320 weapons)**: the Starter pack of 30 core weapons plus 29 themed packs, from Stockpile through Paradox.
- **Bonus (9 packs, 71 weapons)**: eight smaller packs, from Riddle through Roughhouse, plus the mixed Hodgepodge pack.

Expansion weapons are data in `src/shared/arsenal/classic.ts` and `bonus.ts`. Each row is `id | Name :: description :: spec`, and the spec language is documented in `src/shared/arsenal/parse.ts`. Keep ids fixed when renaming, because saved settings and online play use them. `src/client/weaponart/pins.ts` picks the icon subject for each id.

## Run

Requires Node 22 and npm.

```sh
npm ci
npm run build
npm start          # http://127.0.0.1:4140
```

`GET /health` returns `{"ok":true}`. Online play uses the `/ws` WebSocket.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `4140` | Port |
| `UMAMI_SCRIPT_URL`, `UMAMI_WEBSITE_ID` | unset | Optional Umami analytics |
| `RESEND_API_KEY`, `SUPPORT_EMAIL` | unset | Email support messages directly through Resend |
| `SUPPORT_FROM` | `Craterfall <deal@setdaily.app>` | Sender for that email |
| `SUPPORT_RELAY_URL` | `https://setdaily.app/api/feedback` | Where support messages go without Resend settings |

The server also serves `/privacy` and `/support`. Messages from the support form reach the developer through the same inbox as Set Daily feedback, marked `[Craterfall support]`.

## Develop

```sh
npm run dev        # Vite on :5173, server on :4141
npm test
npm run typecheck
npm run smoke      # headless browser check against a running server
```

The deterministic simulation lives in `src/shared` and runs on both the client and the server. The server validates each turn and sends the resulting state snapshot.

## Sound, effects and staging

All sound and music is synthesized in code (`src/client/sound`), so the game ships no audio files. `src/client/director.ts` stages each battle with sound, haptics, camera moves, slow motion and callouts, and `src/client/gfx/spectacle.ts` adds weather and lingering effects. None of this touches the simulation, and online matches skip slow motion. `?weather=storm` pins the weather for testing.

While effects are on screen, `src/client/gfx/gpu-fx.ts` composites the frame with WebGL2. It relights the terrain, tanks and scenery from explosions, projectiles and beams, adds shockwave and heat distortion, bloom and the extra particles in `src/client/gfx/gpu-swarm.ts`, and draws the same effect sprites as the 2D path. Quality steps down when frames run long, and the game falls back to the 2D effects when WebGL2 is missing or its context is lost. `?fx=off` forces the 2D effects and `?fx=high`, `medium` or `low` pins a quality level.

## Branding

`brand/` holds the source art for the logo: the mark, app icon, favicon, wordmark, lockups and social preview. `scripts/brand.mjs` draws them and exports the iOS app icon, launch logo, web icons, social preview image and the title screen art in `src/client/brand-art.ts`. Run `CHROME_PATH=/path/to/chrome npm run brand` after changing it.

## iOS app

The iOS app in `ios/` is a native Swift shell around the same game. `npm run build:ios` bundles `src/client` and `src/shared` with the fonts into `ios/Game`, and the shell serves that bundle from inside the app, so play is fully offline. iOS offers vs CPU and Pass & Play; the iOS build leaves out online play and the server. `ios/Craterfall/Haptics.swift` plays Core Haptics patterns for damage dealt or taken and for winning, and `src/client/haptics.ts` spaces out the pulses of multi-hit weapons. Players can set haptics to Off, Light or Full in Settings.

On iPad the game has layouts of its own (`src/ios/ipad.css`, chosen by `tabletLayout` in `src/client/viewport.ts`). They follow every orientation and live resizing in Split View, Slide Over and Stage Manager, and keep the weapon card docked beside the list. Touch, Apple Pencil, trackpads and hardware keyboards all work. With a keyboard, the title screen also takes `1`/`2` for the mode, `Enter` for the draft, `Q` for Quick Start, `B` for the arsenal and `S` for Settings. The canvas is held to about 3.2 million pixels, and iPads without a haptic engine hide the haptics setting.

```sh
npm run ios             # build the game bundle and open Xcode
npm run ios -- --build  # build the game bundle and compile for the Simulator
```

Build with Xcode 27.2 or later so the app fills the open iPhone Duo. The bundle ID, team and version live in `ios/Config/App.xcconfig`. After editing `ios/project.yml`, regenerate the project with `cd ios && xcodegen generate`.

`.github/workflows/ios-testflight.yml` tests and archives the app, and uploads pushes to `main` to TestFlight with Apple Cloud Signing. It needs the `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `ASC_API_KEY_P8_BASE64` repository secrets and an App Store Connect app with the same bundle ID, and skips the upload until both exist. Run it by hand from the Actions tab to upload on demand. On pull requests and on manual runs without an upload, the same job also resizes the running game on an iPad simulator and saves screenshots as the `ipad-screenshots` artifact.

The App Store listing, screenshots and the workflow that fills them in are described in [`app-store/README.md`](app-store/README.md).

## Deploy on the NUC

```sh
git clone https://github.com/samoht625/craterfall.git ~/www/craterfall
cd ~/www/craterfall
./scripts/deploy-nuc.sh
```

The script builds the app, installs `deploy/craterfall.service` as a `systemd --user` unit, checks `/health`, and copies `deploy/craterfall.caddy` into `~/config/caddy/sites.d`. Put optional settings in a `.env` file in the checkout. Run the script again to update. The Caddy site serves `https://craterfall.tido.site` and permanently redirects the game's previous hostname there, keeping the path and query.
