"""
Run one clip:

    python -m vision_engine.run clip.mp4 --out result.json
    python -m vision_engine.run clip.mp4 --out result.json --marks marked-frames.json

With --marks (a file saved by the web app's film marking page) positions come
out in field yards, assuming the camera does not move during the clip.
"""
from __future__ import annotations

import argparse

from .perception import MODELS, Options, run_clip
from .registration import LandmarkRegistration


def main() -> None:
    parser = argparse.ArgumentParser(description="RepWon vision engine: one clip in, player tracks out.")
    parser.add_argument("clip")
    parser.add_argument("--out", required=True)
    parser.add_argument("--model", default="small", choices=MODELS)
    parser.add_argument("--fps", type=float, default=12.0, help="frames per second to look at")
    parser.add_argument("--threshold", type=float, default=0.4)
    parser.add_argument("--max-seconds", type=float, default=None)
    parser.add_argument("--marks", default=None, help="marked-frames file with field spots for a still camera")
    parser.add_argument("--frame-id", default=None, help="which marked frame's field spots to use (default: the first)")
    args = parser.parse_args()

    registration = LandmarkRegistration.from_marks_file(args.marks, args.frame_id) if args.marks else None
    result = run_clip(args.clip, Options(model=args.model, sample_fps=args.fps, threshold=args.threshold, max_seconds=args.max_seconds), registration)
    with open(args.out, "w") as f:
        f.write(result.to_json())
    teams = {team: sum(1 for tr in result.tracks if tr.team == team) for team in ("a", "b", "unknown")}
    print(f"{len(result.tracks)} tracks over {result.cost.frames} frames in {result.cost.seconds}s on {result.cost.device}; teams {teams}; space {result.space}")
    for note in result.notes:
        print("note:", note)


if __name__ == "__main__":
    main()
