"""
Picture to field. This is the only part of the engine that depends on where
the camera is: a sideline camera and a drone each get their own adapter here,
and everything before and after is shared.

Today there are two adapters:
- none: positions stay in pixels.
- landmarks: a person marked painted field spots on one frame (the web app's
  film marking page). Right only while the camera holds still.

The adapter that finds yard lines and hashes by itself, frame by frame, is
the piece that has to be trained on real film.
"""
from __future__ import annotations

import json
from typing import Protocol

import numpy as np


class Registration(Protocol):
    space: str

    def to_field(self, t: float, x: float, y: float) -> tuple[float, float]: ...


class NoRegistration:
    space = "pixels"

    def to_field(self, t: float, x: float, y: float) -> tuple[float, float]:
        return x, y


# yards from the near sideline for each painted reference, NFHS 11-player
NFHS_WIDTH = 160 / 3
LATERAL_NFHS = {
    "near_sideline": 0.0,
    "near_numbers": 9.0,
    "near_hash": 160 / 9,
    "far_hash": NFHS_WIDTH - 160 / 9,
    "far_numbers": NFHS_WIDTH - 9.0,
    "far_sideline": NFHS_WIDTH,
}


class LandmarkRegistration:
    """A fixed picture-to-field mapping from four or more marked spots."""

    space = "field"

    def __init__(self, pixel_points: list[tuple[float, float]], field_points: list[tuple[float, float]]):
        import cv2

        if len(pixel_points) < 4:
            raise ValueError("Need at least 4 marked field spots.")
        h, _ = cv2.findHomography(np.array(pixel_points, dtype=np.float64), np.array(field_points, dtype=np.float64))
        if h is None:
            raise ValueError("The marked spots can't fix the picture (all on one line?).")
        self.h = h

    def to_field(self, t: float, x: float, y: float) -> tuple[float, float]:
        v = self.h @ np.array([x, y, 1.0])
        return float(v[0] / v[2]), float(v[1] / v[2])

    @classmethod
    def from_marks_file(cls, path: str, frame_id: str | None = None) -> "LandmarkRegistration":
        """Read one frame's landmarks from a marked-frames file saved by the film marking page."""
        with open(path) as f:
            data = json.load(f)
        frames = data["frames"]
        frame = next((fr for fr in frames if fr["id"] == frame_id), None) if frame_id else frames[0]
        if frame is None:
            raise ValueError(f"No frame {frame_id} in {path}.")
        spots = [(lm["px"], (lm["along"], LATERAL_NFHS[lm["ref"]])) for lm in frame["landmarks"]]
        return cls([tuple(px) for px, _ in spots], [fld for _, fld in spots])
