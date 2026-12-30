#!/usr/bin/env bash
# Build and (re)start Craterfall on the NUC as a systemd user service.
# Run from the checkout, ideally ~/www/craterfall.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT="$UNIT_DIR/craterfall.service"
CADDY_DIR="${CADDY_SITES_DIR:-$HOME/config/caddy/sites.d}"
PORT="${PORT:-4140}"

cd "$ROOT"

if [[ "${SKIP_PULL:-0}" != "1" && -d .git ]]; then
  git pull --ff-only
fi

NODE_BIN="$(command -v node)" || { echo "node is not on PATH" >&2; exit 1; }
echo "Using node $("$NODE_BIN" -v) at $NODE_BIN"

npm ci
npm run build

mkdir -p "$UNIT_DIR"
# Point the unit at this checkout and the node binary found on PATH.
sed -e "s|%h/www/craterfall|$ROOT|g" \
    -e "s|/usr/bin/env node|$NODE_BIN|" \
    -e "s|PORT=4140|PORT=$PORT|" \
    deploy/craterfall.service > "$UNIT"

systemctl --user daemon-reload
systemctl --user enable craterfall.service
systemctl --user restart craterfall.service

for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    echo "Craterfall is healthy on 127.0.0.1:$PORT"
    break
  fi
  sleep 0.5
done
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null || {
  echo "Health check failed. See: journalctl --user -u craterfall -n 50" >&2
  exit 1
}

if [[ -d "$CADDY_DIR" ]]; then
  if ! cmp -s deploy/craterfall.caddy "$CADDY_DIR/craterfall.caddy"; then
    cp deploy/craterfall.caddy "$CADDY_DIR/craterfall.caddy"
    echo "Installed $CADDY_DIR/craterfall.caddy"
    if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx tido-caddy; then
      docker exec tido-caddy caddy reload --config /etc/caddy/Caddyfile \
        || echo "Reload Caddy manually to pick up the new site." >&2
    else
      echo "Reload Caddy to pick up the new site."
    fi
  fi
else
  echo "Caddy sites dir $CADDY_DIR not found; install deploy/craterfall.caddy yourself."
fi

if ! loginctl show-user "$(id -un)" -p Linger 2>/dev/null | grep -q 'Linger=yes'; then
  echo "Tip: run 'sudo loginctl enable-linger $(id -un)' so the service starts at boot."
fi

echo "Done: https://craterfall.tido.site"
