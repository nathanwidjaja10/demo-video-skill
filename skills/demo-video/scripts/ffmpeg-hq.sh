#!/bin/bash
# Stand-in for Playwright's bundled ffmpeg, which `link-ffmpeg.mjs` links to this file.
#
# Playwright records with "-c:v vp8 ... -b:v 1M -threads 1". At 1920x1080 that single-threaded VP8 encoder falls minutes
# behind the page (a six-minute take left a six-minute backlog at the end) and the text stays soft. For the recording
# command this swaps the VP8 options for multi-threaded H.264 ultrafast at near-lossless quality, in a Matroska file under
# Playwright's .webm name (ffmpeg reads it by content, not by extension). Any other call passes through unchanged.
#
# The real ffmpeg is $DEMO_FFMPEG, else the first `ffmpeg` on PATH. It must include libx264 (check with doctor.mjs).
# DEMO_X264_CRF (default 14) trades file size for quality; the raw recording is only an intermediate.
FFMPEG_BIN="${DEMO_FFMPEG:-$(command -v ffmpeg)}"
if [ -z "$FFMPEG_BIN" ] || [ ! -x "$FFMPEG_BIN" ]; then
  echo "[ffmpeg-hq] no ffmpeg found: install it or set DEMO_FFMPEG" >&2
  exit 127
fi
args=("$@")
out=()
skip=0
swapped=0
n=${#args[@]}
for ((i = 0; i < n; i++)); do
  a="${args[$i]}"
  if [ "$a" = "-c:v" ] && [ "${args[$((i+1))]}" = "vp8" ]; then
    out+=(-c:v libx264 -preset ultrafast -tune stillimage -crf "${DEMO_X264_CRF:-14}" -pix_fmt yuv420p -threads 0)
    skip=1; swapped=1; i=$((i+1)); continue
  fi
  if [ $skip = 1 ]; then
    case "$a" in
      -qmin|-qmax|-crf|-deadline|-speed|-b:v|-threads) i=$((i+1)); continue ;;
      *) skip=0 ;;
    esac
  fi
  if [ $swapped = 1 ] && [ $i = $((n-1)) ]; then out+=(-f matroska); fi
  out+=("$a")
done
exec "$FFMPEG_BIN" "${out[@]}"
