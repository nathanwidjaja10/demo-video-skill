#!/bin/bash
# Prints the facts of a finished video and writes a contact sheet to look at, instead of watching the whole thing.
# usage: check-video.sh <video.mp4> [sheet.png] [frames=12]
# Checks: duration, codecs, size, frame rate, an audio stream, how loud it is (a silent video is the usual failure), and a
# tiled screenshot every duration/frames seconds. Look at the sheet for: captions present, each scene matching its narration,
# no spinner, banner, popup or error page in frame, nothing that gives away private data.
set -e
VIDEO="${1:?usage: check-video.sh <video.mp4> [sheet.png] [frames]}"
SHEET="${2:-${VIDEO%.*}-sheet.png}"
FRAMES="${3:-12}"
command -v ffprobe >/dev/null || { echo "ffprobe not found (install ffmpeg)"; exit 1; }
DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$VIDEO")
echo "file:     $VIDEO"
echo "duration: ${DUR}s"
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,profile,width,height,r_frame_rate,pix_fmt -of default=nw=1 "$VIDEO" | sed 's/^/video:    /'
if ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$VIDEO" | grep -q .; then
  ffprobe -v error -select_streams a:0 -show_entries stream=codec_name,sample_rate,channels -of default=nw=1 "$VIDEO" | sed 's/^/audio:    /'
  ffmpeg -hide_banner -nostats -i "$VIDEO" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume" | sed 's/^.*\] /loudness: /'
else
  echo "audio:    NONE (no audio stream)"
fi
STEP=$(python3 -c "print(max(0.1, float('$DUR') / int('$FRAMES')))")
COLS=4
ROWS=$(( (FRAMES + COLS - 1) / COLS ))
ffmpeg -y -hide_banner -loglevel error -i "$VIDEO" -vf "fps=1/${STEP},scale=640:-1,tile=${COLS}x${ROWS}:padding=6:color=0x222222" -frames:v 1 "$SHEET"
echo "sheet:    $SHEET"
