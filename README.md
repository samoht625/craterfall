# Pocket Tanks

A modern web take on the 2001 artillery game Pocket Tanks, with the original 30-weapon pack.

- **Online**: create a room and share the link (`/?room=ABCD`) or the 4-letter code. No login. Refreshing or switching tabs resumes your seat.
- **1 Player vs CPU**: difficulty 1–10.
- **2 Player Pass & Play** on one device.
- **Target Practice**: all 30 weapons unlocked, with a Reset Terrain button.

Each match is 10 volleys. Draft 10 weapons each from a random pool of 20, or use Quick Start. Hits score points, self-hits cost points, and the highest score wins. Tanks get 4 moves per match.

Controls: drag on the battlefield to aim, or use the dock. Keyboard: `←`/`→` angle, `↑`/`↓` power (hold Shift for 5), `,`/`.` move, `A`/`Z` weapon, `Space` fire.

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

## Deploy on the NUC

```sh
git clone https://github.com/samoht625/pocket-tanks.git ~/www/pocket-tanks
cd ~/www/pocket-tanks
./scripts/deploy-nuc.sh
```

The script builds the app, installs `deploy/pocket-tanks.service` as a `systemd --user` unit, checks `/health`, and copies `deploy/pocket-tanks.caddy` into `~/config/caddy/sites.d`. Put optional settings in a `.env` file in the checkout. Run the script again to update.
