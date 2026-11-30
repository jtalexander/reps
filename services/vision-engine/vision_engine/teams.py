"""
Splitting players into two teams by jersey color.

Each track gets one color: the middle of its torso patches over the clip.
Those colors are split into two groups. A track whose color sits between
the groups (an official, a coach on the sideline) is left "unknown".
"""
from __future__ import annotations

import numpy as np


def torso_color(frame_bgr: np.ndarray, box: tuple[float, float, float, float]) -> np.ndarray | None:
    """The typical color of the upper-middle of a player's box, in Lab. None when the box is too small."""
    import cv2

    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w < 6 or h < 12:
        return None
    # the jersey: the middle half across, from a fifth to half way down
    cx0, cx1 = int(x0 + 0.25 * w), int(x0 + 0.75 * w)
    cy0, cy1 = int(y0 + 0.2 * h), int(y0 + 0.5 * h)
    patch = frame_bgr[max(cy0, 0) : cy1, max(cx0, 0) : cx1]
    if patch.size == 0:
        return None
    lab = cv2.cvtColor(patch, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    return np.median(lab, axis=0)


def split_two(colors: dict[int, np.ndarray], iterations: int = 20) -> dict[int, tuple[str, float]]:
    """
    Two-group split of one color per track. Returns track id -> (team, confidence).
    Confidence is 0 when a color is exactly between the two groups and near 1
    when it sits on one of them.
    """
    ids = list(colors)
    if len(ids) < 2:
        return {i: ("unknown", 0.0) for i in ids}
    data = np.stack([colors[i] for i in ids]).astype(np.float32)
    # start from the two colors farthest apart: no random seed, same answer every run
    dists = np.linalg.norm(data[:, None] - data[None], axis=2)
    a, b = np.unravel_index(np.argmax(dists), dists.shape)
    centers = np.stack([data[a], data[b]])
    for _ in range(iterations):
        d = np.linalg.norm(data[:, None] - centers[None], axis=2)
        labels = d.argmin(axis=1)
        new = np.stack([data[labels == k].mean(axis=0) if (labels == k).any() else centers[k] for k in (0, 1)])
        if np.allclose(new, centers):
            break
        centers = new
    d = np.linalg.norm(data[:, None] - centers[None], axis=2)
    labels = d.argmin(axis=1)
    gap = float(np.linalg.norm(centers[0] - centers[1]))
    out: dict[int, tuple[str, float]] = {}
    for i, track_id in enumerate(ids):
        near, far = float(d[i].min()), float(d[i].max())
        confidence = 0.0 if far == 0 else max(0.0, min(1.0, (far - near) / (far + near)))
        # the two groups look the same color: nobody can be told apart
        if gap < 8:
            out[track_id] = ("unknown", 0.0)
        else:
            out[track_id] = (("a", "b")[int(labels[i])] if confidence >= 0.2 else "unknown", confidence)
    return out
