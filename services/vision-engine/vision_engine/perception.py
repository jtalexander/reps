"""
Finding the players in each sampled frame and keeping the same number on
each one from frame to frame.
"""
from __future__ import annotations

import time
from dataclasses import dataclass

import numpy as np

from . import ENGINE_VERSION
from .contract import ClipResult, Cost, Point, Track, round_points
from .registration import NoRegistration, Registration
from .teams import split_two, torso_color

# Detection weights that are Apache-2.0. The XL and 2XL weights are under a platform licence: never add them here.
MODELS = ("nano", "small", "medium", "large")
PERSON = "person"


@dataclass
class Options:
    model: str = "small"
    sample_fps: float = 12.0
    threshold: float = 0.4
    max_seconds: float | None = None


def _detector(name: str):
    import rfdetr

    if name not in MODELS:
        raise ValueError(f"Model must be one of {MODELS}.")
    return getattr(rfdetr, f"RFDETR{name.capitalize()}")()


def _only_people(detections):
    """Keep the people. The detector names each box; numbers differ between weight sets, so go by the name."""
    names = detections.data.get("class_name") if detections.data else None
    if names is None:
        return detections, False
    return detections[np.asarray(names) == PERSON], True


def run_clip(path: str, options: Options | None = None, registration: Registration | None = None) -> ClipResult:
    import cv2
    import torch
    from trackers import ByteTrackTracker

    options = options or Options()
    registration = registration or NoRegistration()
    started = time.time()

    video = cv2.VideoCapture(path)
    if not video.isOpened():
        raise ValueError(f"Can't open {path}.")
    fps = video.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(video.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(video.get(cv2.CAP_PROP_FRAME_HEIGHT))
    step = max(1, round(fps / options.sample_fps))
    sampled_fps = fps / step

    model = _detector(options.model)
    named = True
    tracker = ByteTrackTracker(frame_rate=sampled_fps, lost_track_buffer=int(sampled_fps * 2))

    tracks: dict[int, Track] = {}
    colors: dict[int, list[np.ndarray]] = {}
    notes: list[str] = []
    index = frames = 0
    last_t = 0.0
    while True:
        ok, frame = video.read()
        if not ok:
            break
        t = index / fps
        index += 1
        if (index - 1) % step:
            continue
        if options.max_seconds is not None and t > options.max_seconds:
            break
        frames += 1
        last_t = t
        detections = model.predict(frame[:, :, ::-1].copy(), threshold=options.threshold)
        detections, ok_names = _only_people(detections)
        named = named and ok_names
        tracked = tracker.update(detections, frame=frame, timestamp=t)
        if tracked.tracker_id is None:
            continue
        for box, confidence, track_id in zip(tracked.xyxy, tracked.confidence if tracked.confidence is not None else [1.0] * len(tracked), tracked.tracker_id):
            if track_id is None or int(track_id) < 0:
                continue
            tid = int(track_id)
            x0, y0, x1, y1 = (float(v) for v in box)
            # a player is where his feet are: the bottom middle of his box
            fx, fy = registration.to_field(t, (x0 + x1) / 2, y1)
            tracks.setdefault(tid, Track(track_id=tid)).points.append(Point(t=t, x=fx, y=fy, confidence=float(confidence)))
            color = torso_color(frame, (x0, y0, x1, y1))
            if color is not None:
                colors.setdefault(tid, []).append(color)
    video.release()

    if not named:
        notes.append("The detector did not name its boxes; every detection was kept, not only people.")
    typical = {tid: np.median(np.stack(c), axis=0) for tid, c in colors.items() if len(c) >= 3}
    for tid, (team, confidence) in split_two(typical).items():
        tracks[tid].team = team  # type: ignore[assignment]
        tracks[tid].team_confidence = confidence
    if registration.space == "pixels":
        notes.append("No field mapping: positions are image pixels, not yards.")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    result = ClipResult(
        engine_version=ENGINE_VERSION,
        detector=f"rfdetr-{options.model}",
        tracker="bytetrack",
        space=registration.space,  # type: ignore[arg-type]
        width=width,
        height=height,
        duration_s=last_t,
        fps_sampled=sampled_fps,
        tracks=sorted(tracks.values(), key=lambda tr: tr.track_id),
        cost=Cost(device=device, seconds=round(time.time() - started, 2), frames=frames),
        notes=notes,
    )
    return round_points(result)
