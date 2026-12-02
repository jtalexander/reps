"""
What the engine hands back. The web app reads this and nothing else.

The engine reports where players were, which of two teams each seems to be
on, and how sure it is. It does not name formations or plays: those rules
live in the web app, on these positions.
"""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from typing import Literal

# "pixels": no field mapping was available, x and y are image pixels.
# "field": x is yards along the field from the goal line at the left of the
#          picture, y is yards across from the sideline nearer the camera
#          (the web app's camera field frame).
Space = Literal["pixels", "field"]
Team = Literal["a", "b", "unknown"]


@dataclass
class Point:
    t: float  # seconds from the start of the clip
    x: float
    y: float
    confidence: float  # the detector's score for this box


@dataclass
class JerseyRead:
    """One reading of the number on a player's jersey, at one moment.

    Every read is reported, not a verdict: a number is often readable only when
    a player walks out of the huddle or turns toward the camera, so the web app
    votes across the whole track (and knows the roster, which the engine does
    not). `number` is the text as read: "7", "12", "00".
    """
    t: float
    number: str
    confidence: float


@dataclass
class Track:
    track_id: int
    team: Team = "unknown"
    team_confidence: float = 0.0
    points: list[Point] = field(default_factory=list)
    # Empty until the engine has a number reader.
    jersey_reads: list[JerseyRead] = field(default_factory=list)


@dataclass
class Cost:
    device: str
    seconds: float
    frames: int


@dataclass
class ClipResult:
    engine_version: str
    detector: str
    tracker: str
    space: Space
    width: int
    height: int
    duration_s: float
    fps_sampled: float
    tracks: list[Track]
    cost: Cost
    notes: list[str] = field(default_factory=list)

    def to_json(self) -> str:
        return json.dumps(asdict(self), separators=(",", ":"))


def round_points(result: ClipResult, digits: int = 2) -> ClipResult:
    """Positions to a sensible precision, so the file stays small."""
    for track in result.tracks:
        for p in track.points:
            p.t = round(p.t, 3)
            p.x = round(p.x, digits)
            p.y = round(p.y, digits)
            p.confidence = round(p.confidence, 3)
        track.team_confidence = round(track.team_confidence, 3)
        for r in track.jersey_reads:
            r.t = round(r.t, 3)
            r.confidence = round(r.confidence, 3)
    return result
