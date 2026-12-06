#!/bin/sh
set -e

DATA_DIR="${DATA_DIR:-/data}"
PUID="${PUID:-99}"
PGID="${PGID:-100}"

if [ "$(id -u)" = "0" ]; then
  # Als root gestartet (Unraid-Standard): Datenverzeichnis vorbereiten und Rechte abgeben.
  if [ "$PUID" = "0" ]; then
    echo '{"level":"warn","msg":"PUID=0 ist nicht erlaubt, verwende 99"}'
    PUID=99
  fi
  mkdir -p "$DATA_DIR"
  if [ "$(stat -c %u "$DATA_DIR")" != "$PUID" ] || [ "$(stat -c %g "$DATA_DIR")" != "$PGID" ]; then
    chown -R "$PUID:$PGID" "$DATA_DIR"
  fi
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups --inh-caps=-all -- "$@"
fi

# Bereits als Nicht-Root gestartet (z. B. docker run --user): direkt ausführen.
exec "$@"
