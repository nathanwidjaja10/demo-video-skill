"""Resample a Playwright recording to real time using the clock marker painted by lib.mjs (the overlay's mkSync).

usage: retime.py <webm> <t0 epoch ms> <width> <height> <out.mp4>
Reads the 34-cell strip in the top 8 px of every frame (cell 0 white, cell 1 black, 32 bits of Date.now() MSB first),
turns it into seconds since t0, then writes one frame per 1/30 s of real time (the latest recorded frame at or before it,
so the video neither runs slow nor drops time), with the strip cropped away and the picture scaled back to full height.
"""
import subprocess, sys
import numpy as np

webm, t0, W, H, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
N, STRIP, FPS = 34, 8, 30
cw = max(4, W // N)

raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', webm, '-vf', f'crop={W}:{STRIP}:0:0,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
fr = np.frombuffer(raw, dtype=np.uint8).reshape(-1, STRIP, W)
nf = len(fr)
mod = 1 << 32
base = t0 % mod
wall = np.full(nf, np.nan)
for i, f in enumerate(fr):
    cell = []
    for k in range(N):
        x = int((k + 0.5) * cw)
        cell.append(f[2:6, max(0, x - cw // 4):x + cw // 4 + 1].mean())
    if cell[0] < 170 or cell[1] > 90:
        continue
    v = 0
    for k in range(32):
        v = (v << 1) | (1 if cell[2 + k] > 128 else 0)
    ms = (v - base) % mod
    if ms > 3600e3:   # a wrapped negative value (frame before t0) or a misread
        ms = ms - mod if ms > mod - 60e3 else np.nan
    wall[i] = ms
good = ~np.isnan(wall)
print(f'[retime] {good.sum()}/{nf} frames carry the marker', file=sys.stderr)
if good.sum() < nf * 0.3:
    sys.exit('[retime] too few marker frames')
idx = np.arange(nf)
wall = np.interp(idx, idx[good], wall[good])
# A misread would break the order; the real clock never goes back, so keep the running maximum after a median-ish clean.
bad = np.where(np.diff(wall) < -200)[0]
for b in bad: wall[b + 1] = wall[b]
wall = np.maximum.accumulate(wall)
dur = wall[-1] / 1000
n_out = int(dur * FPS) + 1
sel = np.clip(np.searchsorted(wall, np.arange(n_out) * 1000 / FPS, side='right') - 1, 0, nf - 1)
print(f'[retime] webm {nf / 25:.1f}s -> real {dur:.1f}s (x{nf / 25 / dur:.3f})', file=sys.stderr)

dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', webm, '-vf', f'crop={W}:{H - STRIP}:0:{STRIP},scale={W}:{H},format=yuv420p', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
fsize = W * H * 3 // 2
j = 0
for i in range(nf):
    buf = dec.stdout.read(fsize)
    if len(buf) < fsize:
        break
    while j < n_out and sel[j] == i:
        enc.stdin.write(buf)
        j += 1
    if j >= n_out:
        break
enc.stdin.close()
enc.wait()
dec.kill()
print(f'[retime] wrote {j}/{n_out} frames', file=sys.stderr)
