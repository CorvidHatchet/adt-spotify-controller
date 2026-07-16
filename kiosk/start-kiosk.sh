#!/bin/sh
# ============================================================================
# start-kiosk.sh — serve the controller on loopback and open it fullscreen.
#
# Loopback (127.0.0.1) matters: Spotify's PKCE flow AND window.crypto.subtle
# both require a "secure context", and 127.0.0.1 counts as one over plain http.
# So we always serve + view via http://127.0.0.1:PORT/ .
#
# Works on: Raspberry Pi OS / any X11 Linux with Chromium, and lightweight
# WPE/cog setups (good for the i.MX6). Picks whatever is installed.
# ============================================================================
set -eu

PORT="${PORT:-8000}"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
URL="http://127.0.0.1:${PORT}/"

# --- 1) static file server on loopback -------------------------------------
start_server() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$APP_DIR" &
  elif command -v busybox >/dev/null 2>&1; then
    ( cd "$APP_DIR" && exec busybox httpd -f -p 127.0.0.1:"$PORT" ) &
  else
    echo "ERROR: need python3 or busybox to serve files" >&2
    exit 1
  fi
  SERVER_PID=$!
}
start_server
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM

# wait for the server to accept connections (portable: no bash /dev/tcp)
i=0
while [ "$i" -lt 30 ]; do
  if command -v curl >/dev/null 2>&1; then
    curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O /dev/null "http://127.0.0.1:$PORT/" && break
  else
    sleep 1; break
  fi
  i=$((i + 1)); sleep 0.2
done

# --- 2) keep the display awake (X11) ---------------------------------------
if command -v xset >/dev/null 2>&1; then
  xset s off || true; xset -dpms || true; xset s noblank || true
fi
if command -v unclutter >/dev/null 2>&1; then unclutter -idle 0 -root & fi

# --- 3) launch a browser in kiosk mode -------------------------------------
CHROME_FLAGS="--kiosk --app=$URL \
  --no-first-run --disable-translate --disable-infobars \
  --noerrdialogs --disable-pinch --overscroll-history-navigation=0 \
  --check-for-update-interval=31536000 --disable-session-crashed-bubble \
  --disable-features=Translate,TranslateUI --autoplay-policy=no-user-gesture-required"

if command -v chromium-browser >/dev/null 2>&1; then
  exec chromium-browser $CHROME_FLAGS
elif command -v chromium >/dev/null 2>&1; then
  exec chromium $CHROME_FLAGS
elif command -v cog >/dev/null 2>&1; then
  # cog = WPE WebKit single-page browser; lean, ideal for the i.MX6 GPU.
  exec cog -P fdo "$URL"
else
  echo "ERROR: no browser found (install chromium or cog)" >&2
  exit 1
fi
