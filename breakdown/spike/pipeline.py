"""Detection + tracking for one clip. No Modal imports, so it also runs locally.

Detector: RF-DETR (Apache 2.0 code and weights for Nano/Small/Medium/Large).
Tracker:  ByteTrack from Roboflow `trackers` (Apache 2.0). `supervision` (MIT) for
          the Detections type and drawing.
Nothing here is AGPL. Do not swap in Ultralytics YOLO or BoxMOT: both are AGPL.

This measures time, not accuracy. The detector is the stock COCO checkpoint and
only the "person" class is kept.
"""

from __future__ import annotations

import json
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MODEL = "RFDETRMedium"
DEFAULT_BATCH = 16
DEFAULT_THRESHOLD = 0.3
# ByteTrack's defaults (start a track at 0.7, first-pass match at 0.6) suit a
# detector trained on the target. Stock COCO weights score small, distant
# players mostly 0.3-0.7, and with the defaults about 4 of 25 people in a crowd
# got a track. These kept about 17 of 25. Tracking is a tiny share of the time,
# so this changes the outputs much more than the cost.
TRACK_ACTIVATION_THRESHOLD = 0.35
TRACK_HIGH_CONF_THRESHOLD = 0.4
# The players sheet: one close-up per track, from the frame where that player's
# box was tallest. It shows whether jersey numbers could be read at this
# resolution at all, before anyone builds a number reader.
SHEET_MIN_CONF = 0.5
SHEET_MAX_PLAYERS = 48
SHEET_CELL_H = 160
SHEET_COLS = 8


@dataclass(frozen=True)
class Config:
    name: str
    max_height: int | None  # None = native resolution
    target_fps: float | None  # None = every frame


CONFIGS = {
    c.name: c
    for c in (
        Config("native_full", None, None),
        Config("720p_full", 720, None),
        Config("720p_10fps", 720, 10.0),
    )
}


def load_model(name: str = DEFAULT_MODEL):
    import rfdetr

    return getattr(rfdetr, name)()


def warmup(model, batch_size: int = DEFAULT_BATCH) -> None:
    """One throwaway batch so CUDA/cuDNN setup is not billed to the first clip."""
    import numpy as np

    model.predict(
        [np.zeros((720, 1280, 3), np.uint8)] * batch_size,
        threshold=DEFAULT_THRESHOLD,
        include_source_image=False,
    )


def frame_step(src_fps: float, target_fps: float | None) -> int:
    """Keep every Nth frame. 30 fps -> 10 fps is N=3; 60 -> 10 is N=6."""
    if not target_fps or src_fps <= target_fps:
        return 1
    return max(1, round(src_fps / target_fps))


def output_size(src_w: int, src_h: int, max_height: int | None) -> tuple[int, int]:
    """Downscale to max_height keeping aspect ratio. Never upscales. Even dims."""
    if not max_height or src_h <= max_height:
        return src_w, src_h
    scale = max_height / src_h
    return int(round(src_w * scale / 2)) * 2, max_height


def percentiles(values: list[float]) -> dict:
    if not values:
        return {"p10": 0.0, "median": 0.0, "p90": 0.0}
    v = sorted(values)

    def at(q: float) -> float:
        return round(v[min(len(v) - 1, int(q * len(v)))], 1)

    return {"p10": at(0.1), "median": at(0.5), "p90": at(0.9)}


def players_sheet(crops: dict[int, tuple], path: Path) -> int:
    """Write a grid of player close-ups. crops: track id -> (height px, BGR crop).

    Crops are enlarged with nearest-neighbour, so every source pixel shows as a
    block: what you see is what a number reader would get. Each cell is labelled
    with the track id and the player's height in pixels. Returns players drawn."""
    import cv2
    import numpy as np

    best = sorted(crops.items(), key=lambda kv: -kv[1][0])[:SHEET_MAX_PLAYERS]
    if not best:
        return 0
    cell_w = SHEET_CELL_H * 3 // 4
    rows = (len(best) + SHEET_COLS - 1) // SHEET_COLS
    label_h = 18
    sheet = np.full((rows * (SHEET_CELL_H + label_h), SHEET_COLS * cell_w, 3), 255, np.uint8)
    for i, (tid, (h_px, crop)) in enumerate(best):
        ch, cw = crop.shape[:2]
        scale = min(SHEET_CELL_H / ch, cell_w / cw)
        img = cv2.resize(crop, (max(1, int(cw * scale)), max(1, int(ch * scale))),
                         interpolation=cv2.INTER_NEAREST)
        r, c = divmod(i, SHEET_COLS)
        y0, x0 = r * (SHEET_CELL_H + label_h), c * cell_w
        ih, iw = img.shape[:2]
        sheet[y0:y0 + ih, x0 + (cell_w - iw) // 2:x0 + (cell_w - iw) // 2 + iw] = img
        cv2.putText(sheet, f"#{tid} {h_px:.0f}px", (x0 + 3, y0 + SHEET_CELL_H + 13),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 0), 1, cv2.LINE_AA)
    cv2.imwrite(str(path), sheet, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return len(best)


class _VideoWriter:
    """Raw BGR frames -> H.264 MP4 through the ffmpeg binary."""

    def __init__(self, path: Path, w: int, h: int, fps: float):
        self.proc = subprocess.Popen(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", f"{fps:.3f}",
                "-i", "-",
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                str(path),
            ],
            stdin=subprocess.PIPE,
        )

    def write(self, frame) -> None:
        self.proc.stdin.write(frame.tobytes())

    def close(self) -> None:
        self.proc.stdin.close()
        if self.proc.wait() != 0:
            raise RuntimeError("ffmpeg failed writing the annotated video")


def process_clip(
    model,
    clip_path: str | Path,
    config: Config,
    json_path: str | Path,
    annotated_path: str | Path | None = None,
    batch_size: int = DEFAULT_BATCH,
    threshold: float = DEFAULT_THRESHOLD,
    sheet_path: str | Path | None = None,
) -> dict:
    """Detect + track every sampled frame. Writes the per-frame JSON and returns
    timing metrics. Stage timings are additive: decode, infer, track, write, and
    annotate (annotate is spike overhead and is excluded from `process_s`).

    With annotated_path, also writes the annotated video; with sheet_path, a
    players sheet (see players_sheet). Both count as annotate time."""
    import cv2
    import supervision as sv
    from trackers import ByteTrackTracker

    clip_path = Path(clip_path)
    cap = cv2.VideoCapture(str(clip_path))
    if not cap.isOpened():
        raise RuntimeError(f"cannot open {clip_path}")
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    src_fps = cap.get(cv2.CAP_PROP_FPS)
    if not src_fps or src_fps != src_fps or src_fps > 240:  # 0, NaN or junk metadata
        src_fps = 30.0

    step = frame_step(src_fps, config.target_fps)
    out_fps = src_fps / step
    out_w, out_h = output_size(src_w, src_h, config.max_height)
    resize = (out_w, out_h) != (src_w, src_h)

    tracker = ByteTrackTracker(
        frame_rate=out_fps,
        track_activation_threshold=TRACK_ACTIVATION_THRESHOLD,
        high_conf_det_threshold=TRACK_HIGH_CONF_THRESHOLD,
    )
    writer = box_ann = label_ann = None
    if annotated_path:
        writer = _VideoWriter(Path(annotated_path), out_w, out_h, out_fps)
        box_ann = sv.BoxAnnotator(thickness=2)
        label_ann = sv.LabelAnnotator(text_scale=0.4, text_padding=2)

    t = {"decode": 0.0, "infer": 0.0, "track": 0.0, "write": 0.0, "annotate": 0.0}
    frames_out: list[dict] = []
    track_ids: set[int] = set()
    n_boxes = 0
    n_dets = 0  # person detections before tracking, to compare with n_boxes
    heights: list[float] = []  # every tracked box's height in processed pixels
    crops: dict[int, tuple] = {}  # track id -> (tallest height, crop), for the sheet
    keep_frames = bool(annotated_path or sheet_path)
    batch_rgb: list = []
    batch_bgr: list = []
    batch_idx: list[int] = []

    def flush() -> None:
        nonlocal n_boxes, n_dets
        if not batch_rgb:
            return
        t0 = time.perf_counter()
        results = model.predict(batch_rgb, threshold=threshold, include_source_image=False)
        t["infer"] += time.perf_counter() - t0

        for i, det in enumerate(results):
            t0 = time.perf_counter()
            if len(det):
                det = det[det.data["class_name"] == "person"]
            n_dets += len(det)
            tracked = tracker.update(det)
            if len(tracked):  # unconfirmed detections come back with id -1
                tracked = tracked[tracked.tracker_id >= 0]
            boxes = [
                [round(float(x1), 1), round(float(y1), 1), round(float(x2), 1), round(float(y2), 1),
                 round(float(conf), 3), int(tid)]
                for (x1, y1, x2, y2), conf, tid in zip(
                    tracked.xyxy, tracked.confidence, tracked.tracker_id
                )
            ] if len(tracked) else []
            n_boxes += len(boxes)
            heights.extend(b[3] - b[1] for b in boxes)
            track_ids.update(b[5] for b in boxes)
            frames_out.append(
                {"frame": batch_idx[i], "t": round(batch_idx[i] / src_fps, 3), "boxes": boxes}
            )
            t["track"] += time.perf_counter() - t0

            if sheet_path and boxes:
                t0 = time.perf_counter()
                fh, fw = batch_bgr[i].shape[:2]
                for x1, y1, x2, y2, conf, tid in boxes:
                    h_px = y2 - y1
                    if conf >= SHEET_MIN_CONF and h_px > crops.get(tid, (0,))[0]:
                        xa, ya = max(0, int(x1)), max(0, int(y1))
                        xb, yb = min(fw, int(x2) + 1), min(fh, int(y2) + 1)
                        if xb > xa and yb > ya:
                            crops[tid] = (h_px, batch_bgr[i][ya:yb, xa:xb].copy())
                t["annotate"] += time.perf_counter() - t0

            if writer:
                t0 = time.perf_counter()
                img = batch_bgr[i]
                if len(tracked):
                    img = box_ann.annotate(img, tracked)
                    img = label_ann.annotate(img, tracked, [f"#{tid}" for tid in tracked.tracker_id])
                writer.write(img)
                t["annotate"] += time.perf_counter() - t0
        batch_rgb.clear()
        batch_bgr.clear()
        batch_idx.clear()

    idx = 0
    while True:
        t0 = time.perf_counter()
        if idx % step:
            ok, frame = cap.grab(), None  # skipped frame: demux/decode only, no copy
        else:
            ok, frame = cap.read()
            if ok:
                if resize:
                    frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_AREA)
                batch_rgb.append(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                if keep_frames:
                    batch_bgr.append(frame)
                batch_idx.append(idx)
        t["decode"] += time.perf_counter() - t0
        if not ok:
            break
        idx += 1
        if len(batch_rgb) >= batch_size:
            flush()
    flush()
    cap.release()

    if writer:
        t0 = time.perf_counter()
        writer.close()
        t["annotate"] += time.perf_counter() - t0
    sheet_players = 0
    if sheet_path:
        t0 = time.perf_counter()
        sheet_players = players_sheet(crops, Path(sheet_path))
        t["annotate"] += time.perf_counter() - t0

    t0 = time.perf_counter()
    Path(json_path).write_text(
        json.dumps(
            {
                "clip": clip_path.name,
                "config": config.name,
                "source": {"width": src_w, "height": src_h, "fps": round(src_fps, 3), "frames": idx},
                # Box coordinates are pixels in this processed size, not the source size.
                "processed": {"width": out_w, "height": out_h, "fps": round(out_fps, 3),
                              "frames": len(frames_out)},
                "box_format": ["x1", "y1", "x2", "y2", "confidence", "track_id"],
                "frames": frames_out,
            },
            separators=(",", ":"),
        )
    )
    t["write"] += time.perf_counter() - t0

    return {
        "clip": clip_path.name,
        "config": config.name,
        "src_width": src_w,
        "src_height": src_h,
        "src_fps": round(src_fps, 3),
        "src_frames": idx,
        "duration_s": round(idx / src_fps, 3),
        "width": out_w,
        "height": out_h,
        "fps": round(out_fps, 3),
        "frames_processed": len(frames_out),
        "detections": n_dets,
        "boxes": n_boxes,
        "tracks": len(track_ids),
        # How tall players are on screen decides whether jersey numbers can be read.
        "player_height_px": percentiles(heights),
        "timings": {k: round(v, 4) for k, v in t.items()},
        "process_s": round(sum(v for k, v in t.items() if k != "annotate"), 4),
        "annotated": bool(annotated_path),
        "sheet_players": sheet_players,
    }


if __name__ == "__main__":
    # Local smoke test (CPU is fine, just slow):
    #   python pipeline.py clip.mp4 outdir [config]
    import sys

    clip, out = Path(sys.argv[1]), Path(sys.argv[2])
    cfg = CONFIGS[sys.argv[3] if len(sys.argv) > 3 else "720p_10fps"]
    out.mkdir(parents=True, exist_ok=True)
    m = load_model()
    print(json.dumps(
        process_clip(m, clip, cfg, out / f"{clip.stem}.{cfg.name}.json",
                     out / f"{clip.stem}.{cfg.name}.annotated.mp4",
                     sheet_path=out / f"{clip.stem}.{cfg.name}.players.jpg"),
        indent=2,
    ))
