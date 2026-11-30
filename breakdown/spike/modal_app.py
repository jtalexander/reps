"""RepWon Breakdown cost spike: detect + track every clip of one game on Modal.

    modal run breakdown/spike/modal_app.py --clips-dir /path/to/game

Knobs are environment variables because Modal fixes GPU type and container
limits when the app is defined, before CLI arguments are parsed:

    SPIKE_GPU=L4              L4 (default) or H100
    SPIKE_MAX_CONTAINERS=10   parallel GPU containers (check your plan's GPU limit)
    SPIKE_CPU=4               physical cores per container
    SPIKE_MEMORY_GIB=8
    SPIKE_BATCH=16            frames per inference batch
    SPIKE_MODEL=RFDETRMedium  RFDETRNano | RFDETRSmall | RFDETRMedium | RFDETRLarge
"""

import json
import os
import sys
import time
from pathlib import Path

import modal

_CONTAINER_BOOT_TS = time.time()  # in a container: when this module was imported

HERE = Path(__file__).parent
GPU = os.environ.get("SPIKE_GPU", "L4")
MAX_CONTAINERS = int(os.environ.get("SPIKE_MAX_CONTAINERS", "10"))
CPU = float(os.environ.get("SPIKE_CPU", "4"))
MEMORY_GIB = float(os.environ.get("SPIKE_MEMORY_GIB", "8"))
BATCH = int(os.environ.get("SPIKE_BATCH", "16"))
MODEL = os.environ.get("SPIKE_MODEL", "RFDETRMedium")
SCALEDOWN_S = 2  # Modal's minimum; idle GPU seconds after the last clip are billed
SPIKE_ENV = {
    "SPIKE_GPU": GPU,
    "SPIKE_BATCH": str(BATCH),
    "SPIKE_MODEL": MODEL,
}

app = modal.App("repwon-breakdown-spike")
vol = modal.Volume.from_name("repwon-breakdown-spike", create_if_missing=True)
DATA = "/data"


def _bake_weights() -> None:
    import rfdetr

    getattr(rfdetr, os.environ["SPIKE_MODEL"])()  # downloads into the image


image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "libgl1", "libglib2.0-0")
    # torch comes in as a dependency of rfdetr. If the container reports
    # "CUDA not available", pin torch/torchvision to a build that matches
    # Modal's driver (see README, "If CUDA is not available").
    # trackers 2.7.1 needs pyDeprecate>=0.12 and rfdetr 1.12.1 needs <0.10, so
    # they cannot be installed together; 2.7.0 accepts both.
    .pip_install("rfdetr==1.12.1", "trackers==2.7.0", "supervision==0.32.3")
    .env(SPIKE_ENV)
    .run_function(_bake_weights)
    .add_local_file(HERE / "pipeline.py", "/root/pipeline.py")
)


@app.cls(
    image=image,
    gpu=GPU,
    cpu=CPU,
    memory=int(MEMORY_GIB * 1024),
    volumes={DATA: vol},
    max_containers=MAX_CONTAINERS,
    scaledown_window=SCALEDOWN_S,
    timeout=60 * 60,
)
class Tracker:
    # One container pool per config value, so every config starts cold.
    config: str = modal.parameter()

    @modal.enter()
    def load(self) -> None:
        import torch

        import pipeline

        if not torch.cuda.is_available():
            raise RuntimeError(
                f"CUDA not available (torch {torch.__version__}). The spike must not "
                "silently run on CPU. See README: 'If CUDA is not available'."
            )
        self.pipeline = pipeline
        self.model = pipeline.load_model(MODEL)
        pipeline.warmup(self.model, BATCH)
        self.gpu_name = torch.cuda.get_device_name(0)
        self.ready_ts = time.time()
        self.init_s = self.ready_ts - _CONTAINER_BOOT_TS
        print(f"ready: {self.gpu_name}, torch {torch.__version__}, init {self.init_s:.1f}s")

    @modal.method()
    def process(self, clip: str, annotate: bool, run_id: str) -> dict:
        started_ts = time.time()
        cfg = self.pipeline.CONFIGS[self.config]
        out_dir = Path(DATA) / "out" / run_id / cfg.name
        out_dir.mkdir(parents=True, exist_ok=True)
        stem = Path(clip).stem
        result = self.pipeline.process_clip(
            self.model,
            Path(DATA) / "clips" / run_id / clip,
            cfg,
            out_dir / f"{stem}.json",
            out_dir / f"{stem}.annotated.mp4" if annotate else None,
            batch_size=BATCH,
        )
        vol.commit()
        result.update(
            container_id=os.environ.get("MODAL_TASK_ID", "unknown"),
            gpu_name=self.gpu_name,
            init_s=self.init_s,
            ready_ts=self.ready_ts,
            started_ts=started_ts,
        )
        return result


def _download(remote: str, local: Path) -> None:
    local.parent.mkdir(parents=True, exist_ok=True)
    with local.open("wb") as f:
        for chunk in vol.read_file(remote):
            f.write(chunk)


@app.local_entrypoint()
def main(
    clips_dir: str,
    out_dir: str = str(HERE / "out"),
    configs: str = "native_full,720p_full,720p_10fps",
    h100_speedup: float = 4.0,
    limit: int = 0,
):
    sys.path.insert(0, str(HERE))
    import costs
    import pipeline

    names = [c.strip() for c in configs.split(",") if c.strip()]
    for n in names:
        if n not in pipeline.CONFIGS:
            raise SystemExit(f"unknown config {n!r}; choose from {list(pipeline.CONFIGS)}")
    if GPU not in costs.GPU_RATE:
        raise SystemExit(f"no rate for SPIKE_GPU={GPU!r}; add it to costs.GPU_RATE")

    src = Path(clips_dir).expanduser()
    clips = sorted(p for p in src.iterdir() if p.suffix.lower() == ".mp4")
    if limit:
        clips = clips[:limit]
    if not clips:
        raise SystemExit(f"no .mp4 files in {src}")
    if len({p.stem for p in clips}) != len(clips):
        raise SystemExit("two clips share a name apart from the extension's case; rename one")

    run_id = time.strftime("%Y%m%d-%H%M%S")
    local_out = Path(out_dir) / run_id
    local_out.mkdir(parents=True, exist_ok=True)

    size_mb = sum(p.stat().st_size for p in clips) / 1e6
    print(f"[{run_id}] uploading {len(clips)} clips ({size_mb:.0f} MB) to the Modal volume")
    t0 = time.time()
    with vol.batch_upload(force=True) as batch:
        for p in clips:
            batch.put_file(p, f"/clips/{run_id}/{p.name}")
    upload_s = time.time() - t0

    clip_names = [p.name for p in clips]
    annotate = [i == 0 for i in range(len(clips))]  # one sample video per config
    rows, raw = [], {}

    for name in names:
        print(f"[{run_id}] {name}: {len(clips)} clips on up to {MAX_CONTAINERS} x {GPU}")
        submit_ts = time.time()
        outputs = list(
            Tracker(config=name).process.map(
                clip_names, annotate, kwargs={"run_id": run_id}, return_exceptions=True
            )
        )
        wall_s = time.time() - submit_ts

        ok = [o for o in outputs if isinstance(o, dict)]
        errors = [
            {"clip": c, "error": repr(o)}
            for c, o in zip(clip_names, outputs)
            if not isinstance(o, dict)
        ]
        for e in errors:
            print(f"  FAILED {e['clip']}: {e['error']}")
        raw[name] = {"wall_s": wall_s, "submit_ts": submit_ts, "clips": ok, "errors": errors}
        if not ok:
            print(f"  {name}: every clip failed, no row in the report")
            continue
        rows.append(
            costs.summarize(
                name, ok, wall_s, submit_ts,
                gpu=GPU, cpu=CPU, mem_gib=MEMORY_GIB, scaledown_s=SCALEDOWN_S,
                h100_speedup=h100_speedup, failed=len(errors),
            )
        )

        for o in ok:
            stem = Path(o["clip"]).stem
            _download(f"out/{run_id}/{name}/{stem}.json", local_out / name / f"{stem}.json")
            if o["annotated"]:
                _download(
                    f"out/{run_id}/{name}/{stem}.annotated.mp4",
                    local_out / name / f"{stem}.annotated.mp4",
                )

    meta = {
        "run_id": run_id, "clips_dir": str(src), "clips": len(clips), "gpu": GPU,
        "max_containers": MAX_CONTAINERS, "cpu": CPU, "mem_gib": MEMORY_GIB,
        "batch": BATCH, "model": MODEL, "scaledown_s": SCALEDOWN_S, "upload_s": upload_s,
    }
    (local_out / "report.json").write_text(
        json.dumps({"meta": meta, "rows": rows, "raw": raw}, indent=2)
    )
    if not rows:
        raise SystemExit("no config produced results; see report.json for the errors")
    report = costs.render_markdown(rows, meta)
    (local_out / "report.md").write_text(report)
    print("\n" + report)
    print(f"Outputs: {local_out}")
    print(f"Clips and outputs also remain on the Modal volume 'repwon-breakdown-spike'. "
          f"Delete with: modal volume rm -r repwon-breakdown-spike clips/{run_id}")
