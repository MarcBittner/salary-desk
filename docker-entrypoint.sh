#!/bin/sh
set -e
# A freshly mounted volume is usually owned by root, so ownership is fixed here
# and the server itself then runs without root rights.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  if chown -R node:node "$DATA_DIR" 2>/dev/null; then
    exec setpriv --reuid=node --regid=node --init-groups "$@"
  fi
fi
exec "$@"
