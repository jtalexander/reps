# RepWon Breakdown: cost spike

Measures the GPU time and cost of running player detection + tracking over one
game of film on Modal. It does not measure accuracy. Separate from Install (the
Next.js app in `src/`); nothing here is imported by it.

**Status: not yet run on Modal.** The pipeline was run end to end on CPU with
the exact package versions the image installs, on a clip with people in it, and
the report math was checked with synthetic numbers. The Hudl link download was
tested against a local web server (zip of clips, one .mp4, an expired link, a
web page instead of a file). The Modal app imports and its CLI parses, but no
container has been built or started, so there are no real numbers yet.

## Run it

You need Python 3.10 or newer, a Modal account, and one game of film: either
Hudl's download link (below) or a folder of `.mp4` files on your computer.
Ideally one file per play. A single full-game file also works, but then one
container does the whole game and the wall clock is the whole game's processing
time.

From the repo root, macOS/Linux (use `--hudl-url "..."` in place of
`--clips-dir ...` for a Hudl link):

```bash
python3 -m venv .venv-spike && source .venv-spike/bin/activate
pip install modal==1.6.4     # the only local dependency
modal setup                  # once: opens a browser to log in
modal run breakdown/spike/modal_app.py --clips-dir /path/to/game --limit 3
modal run breakdown/spike/modal_app.py --clips-dir /path/to/game
```

Windows (PowerShell):

```powershell
py -m venv .venv-spike; .venv-spike\Scripts\Activate.ps1
pip install modal==1.6.4
modal setup
modal run breakdown/spike/modal_app.py --clips-dir "C:\path\to\game" --limit 3
modal run breakdown/spike/modal_app.py --clips-dir "C:\path\to\game"
```

### Film from Hudl (nothing downloads to your computer)

1. In Hudl, open the game, choose Download, and pick **individual clips** (Hudl
   then makes a .zip with one .mp4 per play) rather than one combined video.
2. When the "download is ready" email arrives, right-click its Download link and
   choose Copy link. Do not click it.
3. Pass the link with `--hudl-url` in quotes, in place of `--clips-dir`:

```bash
modal run breakdown/spike/modal_app.py --hudl-url "https://...the link..." --limit 3
```

A small CPU container on Modal (no GPU, 2 cores) downloads the link straight
onto the Modal volume and unpacks the .mp4 clips in play order (Clip 2 before
Clip 10). The report's "Film in" line gives the download time and its cost,
which is kept out of the GPU table. Any direct link to an .mp4 or a .zip of
.mp4s works the same way.

- The link expires. If you get "HTTP 403/404/410" or "opened a web page", start
  a new download in Hudl and use the new link. If the link opens a Hudl page
  with a Download button, copy that button's link instead.
- The link works for anyone who has it, so it is never printed or saved in the
  report (only its host is). Don't paste it into chats or issues.
- `--limit 3` still downloads the whole game once, then processes the first 3
  clips. Each run downloads again; the earlier copy stays on the volume until
  you delete it (the command is printed at the end).

Do the `--limit 3` run first. The first run builds the image (a few minutes,
about 400 MB of weights baked in) and shows whether the GPU is visible before
you pay for a full game. Later runs reuse the image. Set knobs as environment
variables before `modal run`: `SPIKE_GPU=H100 modal run ...` in bash,
`$env:SPIKE_GPU="H100"` then `modal run ...` in PowerShell.

It puts the clips on a Modal volume (uploaded from your folder, or downloaded
from the Hudl link on Modal), then runs three configs one after
another, each on its own cold pool of L4 containers with clips in parallel:

| Config | Resolution | Frames |
|---|---|---|
| `native_full` | as recorded | every frame |
| `720p_full` | downscaled to 720 high (never upscaled) | every frame |
| `720p_10fps` | downscaled to 720 high | every Nth frame, N = round(fps / 10) |

Output lands in `breakdown/spike/out/<run>/` (git-ignored):

- `report.md`: the table (also printed), `report.json`: every per-clip number
- `<config>/<clip>.json`: per-frame boxes `[x1, y1, x2, y2, confidence, track_id]`,
  in pixels of the processed size
- `<config>/<first clip>.annotated.mp4`: one sample video per config
- `<config>/<first clip>.players.jpg`: every player in that clip at the moment
  they were tallest on screen, enlarged pixel for pixel and labelled with their
  height in pixels. This answers "could anything read jersey numbers on this
  film?" before anyone builds a number reader: if you cannot read them on the
  sheet, a model will not either. Compare `native_full` with `720p_*`.

Options: `--hudl-url "<link>"` or `--clips-dir <folder>` (one of them), `--configs native_full,720p_10fps`, `--limit N`, `--h100-speedup 4`,
`--out-dir`. Environment variables (set before `modal run`): `SPIKE_GPU` (L4 or
H100), `SPIKE_MAX_CONTAINERS` (default 10), `SPIKE_CPU` (4), `SPIKE_MEMORY_GIB`
(8), `SPIKE_BATCH` (16), `SPIKE_MODEL` (RFDETRMedium).

## What the numbers mean

- **GPU-seconds (processing)**: decode + inference + tracking + JSON writing,
  summed over containers. **Cost per clip** is its mean times the GPU rate, the
  marginal cost on a warm container.
- **GPU-seconds (billed)**: processing plus each container's init (imports,
  model load, warmup) and its 2 s idle tail. **Cost per game** uses this.
- **Wall clock**: submit to last clip finished, i.e. total time to finish the
  game with clips in parallel from a cold start.
- **Cold start**: median time from submit to a fresh container being ready.
- **Frames/s processed**: frames through the pipeline per processing second.
- A second cost column adds CPU and memory, which Modal bills on top of the GPU.
- Writing the annotated sample video is timed separately and excluded.

**H100 is a projection, not a measurement.** Inference time is divided by an
assumed speedup (default 4x); decode, tracking and JSON run on CPU and are kept
as measured. If the report's "Inference share" is low, an H100 costs about 5x
more per second and buys little. To measure instead:
`SPIKE_GPU=H100 modal run ...` (the H100 projection rows are then omitted).

Rates are in `costs.py`: L4 $0.000222/s ($0.80/h), H100 $0.001097/s ($3.95/h).
They were taken from third-party summaries of Modal's pricing page on
2026-11-28. Check https://modal.com/pricing before quoting the output.

## Models and licenses

| Part | Choice | License |
|---|---|---|
| Detector | RF-DETR Medium, stock COCO weights, `person` class only (`rfdetr` 1.12.1) | Apache 2.0 |
| Tracker | ByteTrack from Roboflow `trackers` 2.7.0 | Apache 2.0 |
| Boxes/drawing | `supervision` 0.32.3 | MIT |
| Video decode | OpenCV | Apache 2.0 |
| Hudl download | Python standard library (`fetch.py`) | PSF |

Keep to RF-DETR Nano/Small/Medium/Large. The XL, 2XL, Atto, Femto and Pico
detection models ship under Roboflow's PML licence, which restricts commercial
self-hosting; they are only installed by `rfdetr[plus]`, which this does not use.
Ultralytics YOLO and BoxMOT are AGPL and are not used.

The sample video is encoded by Debian's `ffmpeg` binary with libx264 (GPL),
called as a separate program. That is fine for a spike; a shipped product
should pick its encoder deliberately.

## Things to know when reading the results

- "Player height (px)" in the second table is the median height of a tracked
  player on screen. A jersey number is about a fifth of a player's height, so a
  70 px player carries a number about 14 px tall. As a rough guide, numbers
  under about 15 to 20 px tall are hard to read reliably, by eye or by model;
  below that, number reading needs the native resolution or a tighter camera.

- RF-DETR resizes every frame to its own input size (576x576 for Medium), so
  resolution changes decode and resize time, not inference time. Expect
  `native_full` and `720p_full` to differ mainly in the Decode column.
- If the film is already 720p or smaller, `native_full` and `720p_full` are the
  same workload.
- Frame skipping uses a whole-number stride: 30 fps film gives exactly 10 fps,
  25 fps gives 12.5, 60 gives 10. Skipped frames are still decoded.
- Decode is on CPU (no NVDEC) and inference is plain PyTorch FP32 (no TensorRT,
  no half precision). These are the first levers if the cost needs to come down.
  The cheapest to try is rfdetr's own optimized predictor
  (`model.inference(compile=True, batch_size=..., dtype="float16")`, CUDA graphs
  on GPU). It compiles for a fixed batch size, so the last partial batch of each
  clip would need padding. Not done here because it could not be tested without
  a GPU.
- Tracker thresholds are lowered from ByteTrack's defaults (see
  `pipeline.py`) because the stock COCO detector is unsure of small, distant
  players. Compare "People detected per frame" with "People tracked per frame"
  in the report and the sample video before reading anything into the JSON.
- Cold start compares your computer's clock with the container's. If your clock
  is off by a few seconds, so is that column; sync it before the run.
- With more clips than `SPIKE_MAX_CONTAINERS`, clips queue; wall clock then
  depends on that limit. Modal plans cap concurrent GPUs.
- Clips stay on the Modal volume `repwon-breakdown-spike` after a run. The
  script prints the command to delete them.

## If CUDA is not available

The container refuses to run on CPU. If startup fails with "CUDA not
available", the default PyTorch wheel is built for a newer CUDA than Modal's
GPU driver supports. In `modal_app.py`, install a matching build before
`rfdetr`, for example:

```python
.pip_install("torch", "torchvision", index_url="https://download.pytorch.org/whl/cu128")
```

## Local smoke test

```bash
pip install rfdetr==1.12.1 trackers==2.7.0 supervision==0.32.3
python breakdown/spike/pipeline.py clip.mp4 /tmp/out 720p_10fps
```

## For the real product

Film should come in the same way: a coach pastes Hudl's download link and the
server fetches it, never the coach's computer. In the product the clips go to
R2 storage tied to the schedule event (the game) rather than a Modal volume,
and the link is treated as a secret (not logged, not stored after the fetch).
`fetch.py` has the parts to reuse: download, telling a zip from an .mp4 from a
sign-in page, flattening zip entries so none can write outside the target, and
play-order sorting.
