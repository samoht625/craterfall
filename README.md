# Pocket Tanks

A modern web take on the 2001 artillery game Pocket Tanks, with 391 weapons across 39 packs.

- **Online**: create a room and share the link (`/?room=ABCD`) or the 4-letter code. No login. Refreshing or switching tabs resumes your seat.
- **1 Player vs CPU**: difficulty 1–10.
- **2 Player Pass & Play** on one device.
- **Target Practice**: every weapon in the selected packs, searchable by name, type, or pack, with a Reset Terrain button.

Each match is 10 volleys. Players take turns drafting 10 weapons each from a stock of 20 drawn from the selected packs, or use Quick Start. Hits score points, self-hits cost points, and the highest score wins. Tanks get 4 moves per match.

Controls: drag on the battlefield to aim, or use the console: drag the angle dial and the power gauge. Keyboard: `←`/`→` angle, `↑`/`↓` power (hold Shift for 5), `,`/`.` move, `A`/`Z` weapon, `Space` fire.

## Arsenal

- **Classic (30 packs, 320 weapons)**: the full roster of the PC releases. The Original pack keeps this game's original 30, so some weapons trade places between Original and Deluxe.
- **Mobile expansions (71 weapons)**: weapons from the later mobile-only packs, from Puzzle through Danger. Turbo's five are confirmed; most other pack assignments are inferred, and weapons with no known pack are grouped under Mobile Expansions.

Expansion weapons are data in `src/shared/arsenal/classic.ts` and `mobile.ts`. Each row is `Name :: description :: spec`, and the spec language is documented in `src/shared/arsenal/parse.ts`. A trailing `~` on a name marks behavior reconstructed from partial documentation.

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

## iOS app

The iOS app in `ios/` is a native Swift shell around the same game. `npm run build:ios` bundles `src/client` and `src/shared` with the fonts into `ios/Game`, and the shell serves that bundle from inside the app, so play is fully offline. iOS offers vs CPU and Pass & Play; the iOS build leaves out online play and the server. `ios/PocketTanks/Haptics.swift` plays Core Haptics patterns for each game moment; players can set haptics to Off, Light or Full in Settings.

```sh
npm run ios             # build the game bundle and open Xcode
npm run ios -- --build  # build the game bundle and compile for the Simulator
```

Build with Xcode 27.2 or later so the app fills the open iPhone Duo. The bundle ID, team and version live in `ios/Config/App.xcconfig`. After editing `ios/project.yml`, regenerate the project with `cd ios && xcodegen generate`.

`.github/workflows/ios-testflight.yml` tests and archives the app, and uploads pushes to `main` to TestFlight with Apple Cloud Signing. It needs the `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `ASC_API_KEY_P8_BASE64` repository secrets and an App Store Connect app with the same bundle ID, and skips the upload until both exist.

## Deploy on the NUC

```sh
git clone https://github.com/samoht625/pocket-tanks.git ~/www/pocket-tanks
cd ~/www/pocket-tanks
./scripts/deploy-nuc.sh
```

The script builds the app, installs `deploy/pocket-tanks.service` as a `systemd --user` unit, checks `/health`, and copies `deploy/pocket-tanks.caddy` into `~/config/caddy/sites.d`. Put optional settings in a `.env` file in the checkout. Run the script again to update.
