#!/bin/bash
# Wraps a finished demo mp4 with an animated intro card, an outro card and an optional chapter progress bar (Remotion).
#
# usage: wrap.sh <in.mp4> <props.json> <out.mp4> [extra `remotion render` flags, e.g. --frames=0-89 for a 3 s test]
#
# props.json holds the card text and brand (see props.example.json). "src" and "durationSec" are filled in here, and a missing
# "brand" is taken from demo.config.json ($DEMO_CONFIG or ./demo.config.json). brand.logoFile (optional) is a PNG/SVG path that
# is copied next to the video and shown on the cards; without it a monogram of brand.name is drawn.
# Chapter marks ("at", seconds) come from <segment>.timeline.json that renderSegment() writes.
#
# Renders with your system Chrome ($DEMO_CHROME to override), so no browser is downloaded. Roughly 10 frames per second at
# 1080p on a laptop: a 4-minute video takes about 12 minutes, so run long renders in the background and never together
# with a recording. One render per folder: two wrap.sh runs in the same folder overwrite each other's public/video.mp4.
#
# LICENSE: Remotion is free for individuals and small teams, and needs a paid company license otherwise (see NOTICE.md and
# https://www.remotion.pro/license). You are responsible for checking that your use is covered.
set -e
ORIG="$PWD"
abspath() { (cd "$(dirname "$1")" && printf '%s/%s\n' "$PWD" "$(basename "$1")"); }
# Resolve the arguments before changing directory: they are relative to where the command was typed.
IN=$(abspath "$1"); PROPS=$(abspath "$2"); OUT=$(abspath "$3"); shift 3
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then npm i --no-fund --no-audit --loglevel=error; fi
mkdir -p public out
cp "$IN" public/video.mp4
DUR=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 public/video.mp4)
case "${DEMO_CONFIG:-}" in
  "") CONFIG="$ORIG/demo.config.json" ;;
  /*) CONFIG="$DEMO_CONFIG" ;;
  *) CONFIG="$ORIG/$DEMO_CONFIG" ;;
esac
node -e '
const fs = require("fs"), path = require("path");
const [props, dur, cfgFile] = process.argv.slice(1);
const p = JSON.parse(fs.readFileSync(props, "utf8"));
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8")); } catch {}
p.brand = { ...(cfg.brand || {}), ...(p.brand || {}) };
if (p.brand.logoFile) {
  const ext = path.extname(p.brand.logoFile);
  fs.copyFileSync(p.brand.logoFile, "public/logo" + ext);
  p.brand.logo = "logo" + ext;
}
p.src = "video.mp4";
p.durationSec = +dur;
fs.writeFileSync("out/props.json", JSON.stringify(p));
' "$PROPS" "$DUR" "$CONFIG"
if [ -n "$DEMO_CHROME" ]; then CHROME="$DEMO_CHROME"
elif [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
else CHROME="$(command -v google-chrome || command -v google-chrome-stable || true)"; fi
if [ -n "$CHROME" ]; then set -- --browser-executable="$CHROME" "$@"; fi
npx remotion render DemoWrap "$OUT" --props=out/props.json "$@"
