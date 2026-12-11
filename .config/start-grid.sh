#!/usr/bin/env bash
# Retain the deployed portfolio's static server, routes, MIME types and headers.
set -eu
config=$(mktemp -d)
static_pid=
grid_pid=
cleanup() {
  if [[ -n "$static_pid" ]]; then kill "$static_pid" 2>/dev/null || true; fi
  if [[ -n "$grid_pid" ]]; then kill "$grid_pid" 2>/dev/null || true; fi
  rm -f "$config/site.toml"
  rmdir "$config"
}
trap cleanup EXIT
trap 'exit 0' TERM INT
sed -E 's/^port *=.*/port = 3981/; s/^host *=.*/host = "127.0.0.1"/' \
  .config/static-web-server-deploy.toml > "$config/site.toml"
env -u CONTEXT_DEV_API_KEY static-web-server -w "$config/site.toml" &
static_pid=$!
PORTFOLIO_STATIC_PORT=3981 PORT="${PORT:-80}" node server.mjs &
grid_pid=$!
wait -n "$static_pid" "$grid_pid"
