"""Objective mocap-readiness check for one ComfyUI clip.

Decodes the mp4, splits the frame into regions and reports frame-to-frame pixel
differences so "did the camera move" and "did the feet slide" stop being
judgement calls. Also writes a 2x2 contact sheet so a human can look at the
action itself.

Usage:
    python verify_mocap.py <video.mp4> [sheet.png]
"""
import sys

import av
import numpy as np
from PIL import Image

# (top, bottom, left, right) as fractions of the frame.
REGIONS = {
    "background_upper_left": (0.02, 0.12, 0.02, 0.20),
    "background_upper_right": (0.02, 0.12, 0.80, 0.98),
    "background_lower_left": (0.80, 0.92, 0.02, 0.18),
    "feet": (0.86, 0.97, 0.30, 0.70),
    "calves": (0.70, 0.84, 0.32, 0.68),
    "hips": (0.45, 0.58, 0.33, 0.67),
    "torso": (0.30, 0.44, 0.33, 0.67),
    "head": (0.05, 0.16, 0.40, 0.60),
}

# Measured on accepted clips (geometric shift (0,0) on both camera and feet):
# background 0.53-0.73, feet 0.68-1.87. Limits follow SKILL.md's pass lines.
LIMITS = {
    "background_upper_left": 1.0,
    "background_upper_right": 1.0,
    "background_lower_left": 1.0,
    "feet": 2.0,
    "calves": 1.5,
    "hips": 1.5,
    "torso": 3.0,
    "head": 3.0,
}


def main() -> int:
    src = sys.argv[1]
    sheet_path = sys.argv[2] if len(sys.argv) > 2 else None

    container = av.open(src)
    stream = container.streams.video[0]
    images = [frame.to_image() for frame in container.decode(stream)]
    if not images:
        print(f"no frames decoded from {src}")
        return 1

    gray = np.stack([np.asarray(im.convert("L"), dtype=np.float32) for im in images])
    h, w = gray.shape[1], gray.shape[2]
    fps = float(stream.average_rate) if stream.average_rate else 0.0

    print(f"file      : {src}")
    print(f"codec     : {stream.codec_context.name}")
    print(f"size      : {w}x{h}")
    print(f"fps       : {fps}")
    print(f"frames    : {len(images)}")
    if fps:
        print(f"seconds   : {len(images) / fps:.2f}")
    print("")
    print(f"{'region':24s} {'adj-mean':>9s} {'adj-max':>8s} {'first-last':>11s}  verdict")

    for name, (y0, y1, x0, x1) in REGIONS.items():
        patch = gray[:, int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)]
        adj = np.abs(np.diff(patch, axis=0)).mean(axis=(1, 2))
        span = np.abs(patch[0] - patch[-1]).mean()
        mean = float(adj.mean())
        verdict = "ok" if mean <= LIMITS.get(name, 3.0) else "MOVED"
        print(f"{name:24s} {mean:9.2f} {float(adj.max()):8.2f} {float(span):11.2f}  {verdict}")

    drift = float(np.abs(np.diff(gray[:, int(0.02 * h):int(0.12 * h), :], axis=0)).mean(axis=(1, 2)).sum())
    print(f"\ntotal background drift across clip: {drift:.1f}")

    # Pixel difference alone cannot tell a moving camera from decode flicker:
    # tiled VAE decode leaves per-frame brightness seams with zero real motion.
    # Phase correlation on the background measures geometric shift instead.
    bg = gray[:, int(0.02 * h):int(0.14 * h), int(0.02 * w):int(0.30 * w)]
    feet_region = gray[:, int(0.84 * h):int(0.99 * h), int(0.25 * w):int(0.75 * w)]
    bg_shift, bg_res = best_shift(bg)
    feet_shift, feet_res = best_shift(feet_region)
    print(f"background best shift {bg_shift}  votes {bg_res[0]}/{len(bg) - 1}  "
          f"zero-offset residual {bg_res[2]:.2f}")
    print(f"feet best shift       {feet_shift}  votes {feet_res[0]}/{len(feet_region) - 1}  "
          f"zero-offset residual {feet_res[2]:.2f}")

    camera_ok = bg_shift == (0, 0)
    feet_ok = feet_shift == (0, 0)
    print(f"camera_locked : {camera_ok} (background offset {bg_shift[0]},{bg_shift[1]} px)")
    print(f"feet_planted  : {feet_ok}")

    if sheet_path:
        picks = [images[int(i * (len(images) - 1))] for i in (0.0, 0.34, 0.67, 1.0)]
        sw, sh = picks[0].size
        sheet = Image.new("RGB", (sw * 2, sh * 2))
        for idx, img in enumerate(picks):
            sheet.paste(img.convert("RGB"), ((idx % 2) * sw, (idx // 2) * sh))
        sheet.save(sheet_path)
        print(f"sheet         : {sheet_path}")

    return 0 if camera_ok and feet_ok else 2


def best_shift(stack: np.ndarray, radius: int = 5) -> tuple:
    """Most common frame-to-frame offset that minimises residual difference.

    Phase correlation returns spurious peaks on a near-featureless studio
    background, so search the few plausible offsets directly and compare.
    Returns ((dx, dy), (votes, mean_residual, zero_offset_residual)).
    """
    votes = {}
    zero_res = 0.0
    for i in range(len(stack) - 1):
        a, b = stack[i], stack[i + 1]
        zero_res += float(np.abs(a - b).mean())
        best = (0, 0)
        best_val = np.inf
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                sa = a[max(0, dy):a.shape[0] + min(0, dy), max(0, dx):a.shape[1] + min(0, dx)]
                sb = b[max(0, -dy):b.shape[0] + min(0, -dy), max(0, -dx):b.shape[1] + min(0, -dx)]
                if sa.shape != sb.shape or sa.size == 0:
                    continue
                val = float(np.abs(sa - sb).mean())
                if val < best_val:
                    best_val, best = val, (dx, dy)
        votes[best] = votes.get(best, 0) + 1
    n = max(1, len(stack) - 1)
    offset = max(votes, key=votes.get)
    return offset, (votes[offset], best_val, zero_res / n)


if __name__ == "__main__":
    sys.exit(main())
