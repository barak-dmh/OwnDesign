#!/bin/sh
# Writes js/config.js and the CSP from the environment, then starts Caddy. Fails the deploy
# (non-zero exit) when a variable is missing, empty, or looks like a secret key.
set -eu
: "${PORT:=8080}"
CSP="$(node /app/write-config.mjs /srv/js/config.js)"
export CSP PORT
exec caddy run --config /app/Caddyfile --adapter caddyfile
