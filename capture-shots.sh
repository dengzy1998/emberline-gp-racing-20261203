#!/usr/bin/env bash
# Capture the 4 staged screenshots for EMBERLINE GP v2.1 via headless Chromium.
# Serves game/ on :8091, screenshots ?shot=...&seed=1 at 1280x720, converts to
# JPEG q82 into screenshots/. Usage: ./capture-shots.sh [port]
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${1:-8091}"
CHROME="$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
cd "$DIR"
# Serve game/ if not already up on $PORT.
if ! curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  (node serve.ts --port "$PORT" > /tmp/serve-v21.log 2>&1 &)
  for _ in $(seq 1 20); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
fi
declare -A SHOTS=( [play]=1-race.jpg [start]=2-start.jpg [finish]=3-finish.jpg [title]=4-title.jpg )
for shot in play start finish title; do
  out="/tmp/v21-$shot.png"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --window-size=1280,720 --screenshot="$out" --virtual-time-budget=15000 \
    "http://127.0.0.1:$PORT/?shot=$shot&seed=1" 2>/dev/null
  python3 -c "
from PIL import Image
im = Image.open('$out').convert('RGB')
im.save('screenshots/${SHOTS[$shot]}', 'JPEG', quality=82)
print('${SHOTS[$shot]}', im.size)
"
done
python3 -c "
import os
for f in ['1-race.jpg','2-start.jpg','3-finish.jpg','4-title.jpg']:
    p = os.path.join('screenshots', f)
    print(f, os.path.getsize(p), 'bytes', 'OK' if os.path.getsize(p) <= 262144 else 'OVER 256KiB!')
"
