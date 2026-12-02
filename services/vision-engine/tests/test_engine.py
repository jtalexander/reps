"""Parts of the engine that can be checked without a model or a video."""
import json

import numpy as np
import pytest

from vision_engine.contract import ClipResult, Cost, JerseyRead, Point, Track, round_points
from vision_engine.registration import LATERAL_NFHS, LandmarkRegistration, NoRegistration
from vision_engine.teams import split_two


def test_two_jersey_colors_split_and_an_official_is_left_out():
    rng = np.random.default_rng(0)
    red = {i: np.array([120, 180, 150]) + rng.normal(0, 3, 3) for i in range(11)}
    white = {i + 20: np.array([235, 128, 128]) + rng.normal(0, 3, 3) for i in range(11)}
    official = {99: np.array([178, 154, 139], dtype=float)}  # half way between
    out = split_two({**red, **white, **official})
    assert len({out[i][0] for i in red}) == 1 and len({out[i][0] for i in white}) == 1
    assert out[0][0] != out[20][0]
    assert all(out[i][1] > 0.7 for i in list(red) + list(white))
    assert out[99][0] == "unknown"


def test_one_color_means_nobody_is_told_apart():
    same = {i: np.array([100.0, 130.0, 130.0]) + i * 0.1 for i in range(8)}
    assert {team for team, _ in split_two(same).values()} == {"unknown"}
    assert split_two({1: np.zeros(3)}) == {1: ("unknown", 0.0)}


def test_marked_spots_put_pixels_in_yards():
    truth = np.array([[38.0, -14.0, 300.0], [1.5, -9.0, 900.0], [0.0004, -0.012, 1.0]])  # a made-up sideline camera

    def shoot(along, across):
        v = truth @ np.array([along, across, 1.0])
        return (v[0] / v[2], v[1] / v[2])

    spots = [(30, "near_hash"), (30, "far_hash"), (45, "near_hash"), (45, "far_hash"), (40, "near_sideline")]
    reg = LandmarkRegistration([shoot(a, LATERAL_NFHS[r]) for a, r in spots], [(a, LATERAL_NFHS[r]) for a, r in spots])
    along, across = reg.to_field(0.0, *shoot(37.5, 22.0))
    assert along == pytest.approx(37.5, abs=1e-3) and across == pytest.approx(22.0, abs=1e-3)
    assert reg.space == "field" and NoRegistration().to_field(0, 5, 6) == (5, 6)
    with pytest.raises(ValueError):
        LandmarkRegistration([(0, 0)] * 3, [(0, 0)] * 3)


def test_result_is_plain_json_at_sensible_precision():
    result = ClipResult("0.1.0", "rfdetr-small", "bytetrack", "pixels", 1920, 1080, 4.0, 12.0, [Track(7, "a", 0.91234, [Point(0.08333333, 100.123456, 200.987654, 0.87654)])], Cost("cpu", 3.2, 48))
    data = json.loads(round_points(result).to_json())
    assert data["tracks"][0]["points"][0] == {"t": 0.083, "x": 100.12, "y": 200.99, "confidence": 0.877}
    assert data["tracks"][0]["team"] == "a" and data["cost"]["frames"] == 48


def test_jersey_reads_travel_with_the_track():
    track = Track(3, "a", 0.9, [Point(0.0, 1.0, 2.0, 0.9)], [JerseyRead(1.23456, "12", 0.81234), JerseyRead(2.0, "00", 0.5)])
    result = ClipResult("0.1.0", "rfdetr-small", "bytetrack", "pixels", 1920, 1080, 4.0, 12.0, [track, Track(4)], Cost("cpu", 1.0, 12))
    data = json.loads(round_points(result).to_json())
    assert data["tracks"][0]["jersey_reads"] == [{"t": 1.235, "number": "12", "confidence": 0.812}, {"t": 2.0, "number": "00", "confidence": 0.5}]
    assert data["tracks"][1]["jersey_reads"] == []
