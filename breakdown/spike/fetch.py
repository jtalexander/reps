"""Bring one game in from a download link. No Modal imports, so it also runs locally.

Hudl emails a download link when a game or playlist export is ready. The link is
time-limited and gives either one .mp4 (every clip strung together) or a .zip
with one .mp4 per clip. Any direct link to an .mp4 or a .zip of .mp4s works the
same way.

The link is a bearer link (whoever has it can download the film), so it is never
printed or written to the report; only its host is.
"""

from __future__ import annotations

import re
import shutil
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from email.message import Message
from pathlib import Path

USER_AGENT = "Mozilla/5.0 (compatible; repwon-breakdown-spike)"
CHUNK = 8 << 20
VIDEO_SUFFIXES = {".mp4"}


class NotFilm(Exception):
    """The link worked but did not give us film we can use."""


def natural_key(name: str) -> list:
    """'Clip 2' before 'Clip 10', so --limit takes the first plays of the game."""
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def check_url(url: str) -> str:
    """Return the link's host, or raise ValueError if it is not an http(s) link."""
    parts = urllib.parse.urlparse(url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError(
            "the Hudl link must start with https://. Copy it from the email's "
            "Download button (right-click, Copy link) and put it in quotes."
        )
    return parts.hostname


def filename_from(content_disposition: str | None, final_url: str) -> str:
    if content_disposition:
        m = Message()
        m["content-disposition"] = content_disposition
        name = m.get_filename()
        if name:
            return Path(name).name
    return Path(urllib.parse.unquote(urllib.parse.urlparse(final_url).path)).name


def download(url: str, dest: Path) -> tuple[str, str, int]:
    """Stream the link to dest. Returns (file name, content type, bytes)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url.strip(), headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            name = filename_from(r.headers.get("Content-Disposition"), r.geturl())
            ctype = r.headers.get_content_type()
            with dest.open("wb") as f:
                shutil.copyfileobj(r, f, CHUNK)
    except urllib.error.HTTPError as e:
        hint = (
            " Hudl's emailed links expire; start a new download in Hudl and use the new link."
            if e.code in (401, 403, 404, 410)
            else ""
        )
        raise NotFilm(f"the download link answered HTTP {e.code} ({e.reason}).{hint}") from None
    except urllib.error.URLError as e:
        raise NotFilm(f"could not reach the download link: {e.reason}") from None
    return name, ctype, dest.stat().st_size


def kind_of(path: Path, ctype: str) -> str:
    """'zip', 'mp4' or 'html', from the file's first bytes (headers can lie)."""
    with path.open("rb") as f:
        head = f.read(512)
    if head.startswith(b"PK\x03\x04"):
        return "zip"
    if head[4:8] == b"ftyp":
        return "mp4"
    if ctype in ("text/html", "application/xhtml+xml") or head.lstrip()[:1] == b"<":
        return "html"
    return "unknown"


def safe_name(name: str) -> str:
    stem, suffix = Path(name).stem, Path(name).suffix.lower()
    stem = re.sub(r"[^\w.\-() #]+", "_", stem).strip(" .") or "clip"
    return stem + suffix


def _unique(name: str, taken: set[str]) -> str:
    stem, suffix = Path(name).stem, Path(name).suffix
    candidate, n = name, 2
    while Path(candidate).stem.lower() in taken:
        candidate, n = f"{stem}-{n}{suffix}", n + 1
    taken.add(Path(candidate).stem.lower())
    return candidate


def unpack(raw: Path, name: str, ctype: str, dest: Path) -> list[str]:
    """Put the film from raw into dest as .mp4 files. Returns their names in play order."""
    dest.mkdir(parents=True, exist_ok=True)
    kind = kind_of(raw, ctype)
    taken: set[str] = set()
    out: list[str] = []

    if kind == "zip":
        others: set[str] = set()
        with zipfile.ZipFile(raw) as zf:
            for info in zf.infolist():
                base = Path(info.filename).name
                if info.is_dir() or "__MACOSX" in info.filename or base.startswith("._"):
                    continue
                if Path(base).suffix.lower() not in VIDEO_SUFFIXES:
                    others.add(Path(base).suffix.lower() or base)
                    continue
                # Flattened to the base name, so no entry can write outside dest.
                clip = _unique(safe_name(base), taken)
                with zf.open(info) as src, (dest / clip).open("wb") as f:
                    shutil.copyfileobj(src, f, CHUNK)
                out.append(clip)
        if not out:
            found = ", ".join(sorted(others)) or "nothing"
            raise NotFilm(f"the zip has no .mp4 clips (it has: {found}).")
    elif kind == "mp4":
        clip = safe_name(name or "game.mp4")
        if Path(clip).suffix.lower() != ".mp4":
            clip = Path(clip).stem + ".mp4"
        shutil.move(str(raw), dest / clip)
        out.append(clip)
    elif kind == "html":
        raise NotFilm(
            "the link opened a web page, not a video file. The link has probably "
            "expired, or Hudl wants you signed in. Open it in a browser: if it shows "
            "a Download button, right-click it, Copy link, and pass that link instead."
        )
    else:
        raise NotFilm(f"the link gave a file that is neither .mp4 nor .zip ({ctype}, {name!r}).")

    return sorted(out, key=natural_key)
