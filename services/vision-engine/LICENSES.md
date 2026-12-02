# Licences in the vision engine

RepWon is commercial with private source. Only permissive licences (Apache-2.0, MIT, BSD) are allowed here. Nothing under GPL or AGPL. No Ultralytics YOLO, directly or as a dependency of something else.

Check this file whenever a dependency or a set of model weights is added or upgraded. Check the weights separately from the library: they are often licensed differently.

## Direct dependencies

Versions are what was installed and checked on 2026-11-28. Licences are from each package's own metadata.

| Package | Version | Licence |
| --- | --- | --- |
| rfdetr | 1.12.1 | Apache-2.0 |
| trackers (Roboflow) | 2.7.0 | Apache-2.0 |
| supervision | 0.32.3 | MIT |
| opencv-python-headless | 5.1.0.95 | Apache-2.0 |
| numpy | 2.5.5 | BSD-3-Clause |
| torch (pulled in by rfdetr) | 2.15.0 | BSD-style, with Apache-2.0 and MIT parts |
| torchvision (pulled in by rfdetr) | 0.29.2 | BSD |

## Model weights

| Weights | Used | Licence | How it was checked |
| --- | --- | --- | --- |
| RF-DETR detection, Nano / Small / Medium / Large | Small by default | Apache-2.0 | Roboflow's RF-DETR licensing page and docs, read 2026-11-28. Not read from a licence file shipped with the weights. Re-check against the rfdetr repository at the installed version before shipping. |
| RF-DETR detection, XLarge / 2XLarge | **Never** | Roboflow Platform Model License 1.0 | Tied to a Roboflow plan. `perception.MODELS` does not list them, on purpose. |

The Small weights are trained on COCO. Nothing has been trained on any school's film.

## Everything else that gets installed

All 85 installed packages were scanned on 2026-11-28. None is GPL or AGPL, and Ultralytics is not among them.

Not permissive, and worth knowing about:

- **NVIDIA CUDA runtime libraries** (`nvidia-*`, `cuda-toolkit`): NVIDIA's own proprietary licence. They come with the default PyTorch build and are needed to run on an NVIDIA GPU. They are used as shipped, not modified, and do not require publishing our source. A CPU-only PyTorch build does not include them.
- **FFmpeg inside the OpenCV wheel**: the OpenCV wheels ship an LGPL build of FFmpeg, used as a separate library. If the engine ever ships its own FFmpeg binary, it must be an LGPL build, not a GPL one.

To repeat the scan:

```bash
python - <<'PY'
import importlib.metadata as m, re
for d in m.distributions():
    md = d.metadata
    lic = md.get("License-Expression") or "; ".join(c for c in md.get_all("Classifier") or [] if c.startswith("License")) or (md.get("License") or "")[:60]
    if re.search(r"GPL|Affero|Proprietary|Other", lic, re.I) or not lic:
        print(md["Name"], d.version, lic or "UNKNOWN")
PY
```
