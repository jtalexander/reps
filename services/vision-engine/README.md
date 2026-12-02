# RepWon vision engine

Film in, player tracks out. This is the part of Breakdown that needs a GPU, runs long jobs, and costs money per film, so it is its own service in its own language. It shares no code with the web app and knows nothing about football concepts, playbooks or a team's terminology. See `docs/BREAKDOWN-AUDIT.md` section 3.3 for why.

## What works today

- **Detection**: RF-DETR (Small by default) finds the people in each sampled frame.
- **Tracking**: ByteTrack keeps the same number on each person from frame to frame.
- **Team split**: jersey color, two groups; anyone in between is left "unknown".
- **Field mapping**: none (positions in pixels), or a fixed mapping from spots a person marked on the web app's film marking page. The fixed mapping is right only while the camera holds still.
- **Output**: one JSON file per clip (`vision_engine/contract.py`).

Checked on one public sample clip (two basketball players, 1080p) on a CPU: both players found and tracked, split into two teams, about 3 frames a second including loading the model. One player was lost behind the other and came back with a new number. **It has not seen football film.**

## What does not exist yet

- Finding yard lines and hashes automatically, frame by frame (the model that must be trained on real film).
- Snap detection and splitting a game into plays.
- Anything for a moving or drone camera.
- Running as a service on a GPU: today it is a command you run on a clip.
- Re-joining a track that was lost and found again.
- Reading jersey numbers. The result already has the place for them: each track's `jersey_reads` (every read, with a time and a confidence; empty today). The engine reports reads, not a verdict; the web app votes across the track against the roster (`src/breakdown/rules/identity.ts`). Reads anywhere in the clip count, so a number seen walking out of the huddle names the player at the snap, as long as the track holds. That makes re-joining lost tracks matter more. The model needs a permissive licence like everything else here.

## Run it

```bash
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
python -m pytest -q
python -m vision_engine.run clip.mp4 --out result.json --fps 12
python -m vision_engine.run clip.mp4 --out result.json --marks marked-frames.json   # positions in field yards, still camera
```

The first run downloads the detection weights (about 370 MB) from `repo.roboflow.com`.

## Rules

- Licences: read `LICENSES.md` before adding a dependency or a set of weights.
- Film is private: the engine reads the clip it is given and writes one result file. It must not keep, upload or log frames.
- Camera differences belong in `registration.py` only. If sideline-specific or drone-specific logic shows up anywhere else, that is a design problem.
