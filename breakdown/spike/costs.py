"""Cost math and the report. Pure Python, no I/O."""

from __future__ import annotations

from statistics import median

# Modal list prices, USD per second. Checked 2026-11-28 against third-party
# summaries of modal.com/pricing (the page itself was not reachable from where
# this was written). Confirm at https://modal.com/pricing before quoting numbers.
GPU_RATE = {"L4": 0.000222, "H100": 0.001097}  # $0.80/h and $3.95/h
CPU_RATE_PER_CORE = 0.0000131  # per physical core
MEM_RATE_PER_GIB = 0.00000222

# The H100 column is a projection, not a measurement: only the model-inference
# stage is assumed to speed up; decode, tracking and JSON writing run on CPU and
# are kept as measured. 4x is an assumption. Measure it with SPIKE_GPU=H100.
DEFAULT_H100_SPEEDUP = 4.0


def _money(gpu: str, seconds: float, cpu: float, mem_gib: float) -> dict:
    gpu_only = seconds * GPU_RATE[gpu]
    return {
        "gpu_only": gpu_only,
        "all_in": gpu_only + seconds * (cpu * CPU_RATE_PER_CORE + mem_gib * MEM_RATE_PER_GIB),
    }


def _column(gpu, proc_per_clip, overhead_s, frames, video_s, wall_s, cold_start_s, cpu, mem_gib):
    proc = sum(proc_per_clip)
    n = len(proc_per_clip)
    per_clip = _money(gpu, proc / n, cpu, mem_gib)
    game = _money(gpu, proc + overhead_s, cpu, mem_gib)
    return {
        "gpu": gpu,
        "gpu_seconds": proc,
        "gpu_seconds_billed": proc + overhead_s,
        "gpu_seconds_per_clip": proc / n,
        "fps_processed": frames / proc if proc else 0.0,
        "realtime_factor": video_s / proc if proc else 0.0,
        "wall_clock_s": wall_s,
        "cold_start_s": cold_start_s,
        "cost_per_clip": per_clip["gpu_only"],
        "cost_per_clip_all_in": per_clip["all_in"],
        "cost_per_game": game["gpu_only"],
        "cost_per_game_all_in": game["all_in"],
    }


def summarize(
    config: str,
    results: list[dict],
    wall_s: float,
    submit_ts: float,
    gpu: str = "L4",
    cpu: float = 4.0,
    mem_gib: float = 8.0,
    scaledown_s: float = 2.0,
    h100_speedup: float = DEFAULT_H100_SPEEDUP,
    failed: int = 0,
) -> dict:
    """Roll one config's per-clip results into the report row.

    gpu_seconds        = time spent processing clips (decode + infer + track + JSON),
                         summed over containers. Annotated-video time is excluded.
    gpu_seconds_billed = gpu_seconds + container init (imports, model load, warmup)
                         + the idle tail before each container scales down.
    cost_per_clip      = marginal cost on a warm container (mean gpu_seconds x rate).
    cost_per_game      = gpu_seconds_billed x rate: what this run of the game costs.
    cold_start_s       = median time from submitting the game to a fresh container
                         being ready to process its first clip.
    """
    if not results:
        raise ValueError(f"{config}: no clips succeeded")

    first_by_container: dict[str, dict] = {}
    for r in results:
        c = first_by_container.setdefault(r["container_id"], r)
        if r["started_ts"] < c["started_ts"]:
            first_by_container[r["container_id"]] = r
    containers = list(first_by_container.values())
    init_s = sum(c["init_s"] for c in containers)
    overhead_s = init_s + scaledown_s * len(containers)
    cold_start_s = median(max(0.0, c["ready_ts"] - submit_ts) for c in containers)

    frames = sum(r["frames_processed"] for r in results)
    detections = sum(r.get("detections", 0) for r in results)
    boxes = sum(r["boxes"] for r in results)
    video_s = sum(r["duration_s"] for r in results)
    proc = [r["process_s"] for r in results]
    infer = [r["timings"]["infer"] for r in results]
    stage_totals = {k: sum(r["timings"][k] for r in results) for k in results[0]["timings"]}

    measured = _column(gpu, proc, overhead_s, frames, video_s, wall_s, cold_start_s, cpu, mem_gib)

    row = {
        "config": config,
        "clips": len(results),
        "failed": failed,
        "containers": len(containers),
        "gpu_name": results[0].get("gpu_name"),
        "resolution": f'{results[0]["width"]}x{results[0]["height"]}',
        "fps_sampled": results[0]["fps"],
        "frames_processed": frames,
        "detections_per_frame": detections / frames if frames else 0.0,
        "tracked_per_frame": boxes / frames if frames else 0.0,
        # Median over clips of each clip's median player height, in processed pixels.
        "player_height_px": median(
            r["player_height_px"]["median"] for r in results if "player_height_px" in r
        ) if any("player_height_px" in r for r in results) else 0.0,
        "video_seconds": video_s,
        "container_init_s": init_s / len(containers),
        "stage_seconds": stage_totals,
        "infer_share": stage_totals["infer"] / sum(proc) if sum(proc) else 0.0,
        gpu: measured,
    }

    if gpu == "L4":
        # Projection: inference / speedup, everything else unchanged.
        h_proc = [p - i + i / h100_speedup for p, i in zip(proc, infer)]
        ratio = sum(h_proc) / sum(proc) if sum(proc) else 1.0
        h_wall = cold_start_s + max(0.0, wall_s - cold_start_s) * ratio
        row["H100_projected"] = _column(
            "H100", h_proc, overhead_s, frames, video_s, h_wall, cold_start_s, cpu, mem_gib
        )
        row["H100_projected"]["assumed_infer_speedup"] = h100_speedup
    return row


def _fmt_row(label: str, c: dict) -> str:
    return (
        f"| {label} | {c['gpu_seconds']:.1f} | {c['gpu_seconds_billed']:.1f} | "
        f"{c['wall_clock_s']:.1f} | {c['cold_start_s']:.1f} | {c['fps_processed']:.1f} | "
        f"{c['realtime_factor']:.2f}x | ${c['cost_per_clip']:.5f} | "
        f"${c['cost_per_game']:.4f} | ${c['cost_per_game_all_in']:.4f} |"
    )


def fetch_cost(seconds: float, cpu: float, mem_gib: float) -> float:
    """A CPU-only container (the Hudl download): no GPU charge."""
    return seconds * (cpu * CPU_RATE_PER_CORE + mem_gib * MEM_RATE_PER_GIB)


def _intake_lines(meta: dict) -> list[str]:
    if "download_s" in meta:
        s = meta["download_s"] + meta["unpack_s"]
        cost = fetch_cost(s, meta["fetch_cpu"], meta["fetch_mem_gib"])
        return [
            f"- Film in: Modal downloaded {meta['download_mb']:.0f} MB from the link in "
            f"{meta['download_s']:.0f}s and unpacked it in {meta['unpack_s']:.0f}s on "
            f"{meta['fetch_cpu']:g} CPU cores, about ${cost:.4f} (not in the table)",
        ]
    if "upload_s" in meta:
        return [f"- Film in: uploaded {meta['upload_mb']:.0f} MB from this computer "
                f"in {meta['upload_s']:.0f}s"]
    return []


def render_markdown(rows: list[dict], meta: dict) -> str:
    gpu = meta["gpu"]
    out = [
        f"# Breakdown cost spike: {meta['run_id']}",
        "",
        f"- Clips: {meta['clips']} from `{meta['clips_dir']}`",
        f"- Measured on: {gpu} ({rows[0].get('gpu_name') or 'unknown'}), "
        f"up to {meta['max_containers']} containers, {meta['cpu']} CPU cores, "
        f"{meta['mem_gib']} GiB, batch {meta['batch']}",
        f"- Model: {meta['model']} + trackers ByteTrack (both Apache 2.0)",
    ]
    out += _intake_lines(meta)
    out += [
        f"- Rates: {gpu} ${GPU_RATE[gpu]}/s"
        + (f", H100 ${GPU_RATE['H100']}/s" if gpu == "L4" else "")
        + f", CPU ${CPU_RATE_PER_CORE}/core/s, memory ${MEM_RATE_PER_GIB}/GiB/s",
        "",
        "| Config | GPU-s (processing) | GPU-s (billed) | Wall clock, whole game (s) | "
        "Cold start (s) | Frames/s processed | Speed vs realtime | Cost per clip | "
        "Cost per game | Cost per game incl. CPU+RAM |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        out.append(_fmt_row(f"{r['config']} ({gpu}, measured)", r[gpu]))
        if "H100_projected" in r:
            out.append(_fmt_row(f"{r['config']} (H100, projected)", r["H100_projected"]))
    out += ["", "| Config | Clips | Failed | Containers | Resolution | Sampled fps | Frames | "
            "Container init (s) | Decode s | Infer s | Track s | JSON s | Inference share | "
            "People detected per frame | People tracked per frame | Player height (px) |",
            "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        s = r["stage_seconds"]
        out.append(
            f"| {r['config']} | {r['clips']} | {r['failed']} | {r['containers']} | "
            f"{r['resolution']} | {r['fps_sampled']:.1f} | {r['frames_processed']} | "
            f"{r['container_init_s']:.1f} | {s['decode']:.1f} | {s['infer']:.1f} | "
            f"{s['track']:.1f} | {s['write']:.1f} | {r['infer_share']:.0%} | "
            f"{r['detections_per_frame']:.1f} | {r['tracked_per_frame']:.1f} | "
            f"{r.get('player_height_px', 0):.0f} |"
        )
    out += [
        "",
        "How to read this:",
        "",
        "- GPU-s (processing) is decode + inference + tracking + JSON, summed across "
        "containers. Cost per clip is the mean of that times the GPU rate: the marginal "
        "cost on a warm container.",
        "- GPU-s (billed) adds container init (imports, model load, warmup) and the "
        f"{meta['scaledown_s']}s idle tail per container. Cost per game uses this.",
        "- Wall clock is submit to last clip done, clips in parallel, containers starting cold.",
        "- Cold start is the median time from submit to a fresh container being ready.",
        "- Resolution and Sampled fps show the first clip's values.",
        "- People detected per frame counts `person` boxes from the detector; people tracked "
        "per frame counts the boxes that made it into a track (what the JSON holds). An "
        "all-22 shot should detect about 22 plus officials.",
        "- Player height is the median height of a tracked player's box in the processed "
        "frame. A jersey number is roughly a fifth of that. `<config>/<clip>.players.jpg` "
        "shows each player at their tallest, pixel for pixel: if you cannot read the "
        "numbers there, no number reader will.",
        "- Time writing the annotated sample video and the players sheet is excluded everywhere.",
    ]
    if gpu == "L4":
        sp = rows[0]["H100_projected"]["assumed_infer_speedup"]
        out.append(
            f"- H100 rows are projected, not measured: inference time divided by {sp:g} "
            "(an assumption), CPU stages and cold start unchanged. Run with "
            "`SPIKE_GPU=H100` to measure."
        )
    return "\n".join(out) + "\n"
