"""Direct audio for songs whose uploader blocks YouTube's embedded player (errors 101/150).

The embedded player is still used first. Only when YouTube refuses to embed a song does the
app ask for the song's audio stream (via yt-dlp, the way Limusic and similar clients do) and
play it through a plain <audio> element, proxied through this local backend.

yt-dlp needs a JavaScript runtime (deno, node >= 22 or bun) to unlock YouTube's streams. The
first one found on this computer is used; COLLEGE_OS_JS_RUNTIME=<name>:<path> overrides it.
"""

from __future__ import annotations

import os
import shutil
import threading
import time
from pathlib import Path
from typing import Iterator, Optional
from urllib.parse import parse_qs, urlparse

import requests

_cache: dict[str, dict] = {}
_lock = threading.Lock()
_runtimes: Optional[dict] = None

# Finder-launched apps on macOS get a bare PATH, so look where installers usually put runtimes.
_EXTRA_DIRS = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    str(Path.home() / ".deno" / "bin"),
    str(Path.home() / ".bun" / "bin"),
    str(Path.home() / ".volta" / "bin"),
    str(Path.home() / ".local" / "bin"),
    "C:\\Program Files\\nodejs",
]


class StreamError(Exception):
    pass


class _SilentLogger:
    """yt-dlp prints errors even when quiet; the app reports them itself."""

    def debug(self, msg):
        pass

    def info(self, msg):
        pass

    def warning(self, msg):
        pass

    def error(self, msg):
        pass


def _find(name: str) -> Optional[str]:
    found = shutil.which(name)
    if found:
        return found
    exe = name + (".exe" if os.name == "nt" else "")
    for d in _EXTRA_DIRS:
        p = Path(d) / exe
        if p.is_file() and os.access(p, os.X_OK):
            return str(p)
    nvm = Path.home() / ".nvm" / "versions" / "node"
    if name == "node" and nvm.is_dir():
        versions = sorted(nvm.iterdir(), reverse=True)
        for v in versions:
            p = v / "bin" / "node"
            if p.is_file():
                return str(p)
    return None


def js_runtimes() -> dict:
    """{runtime: {"path": ...}} for yt-dlp, preferring deno, then node, then bun."""
    global _runtimes
    if _runtimes is not None:
        return _runtimes
    override = os.environ.get("COLLEGE_OS_JS_RUNTIME", "")
    found: dict = {}
    if ":" in override:
        name, _, path = override.partition(":")
        found[name.strip().lower()] = {"path": path.strip()}
    for name in ("deno", "node", "bun"):
        if name in found:
            continue
        path = _find(name)
        if path:
            found[name] = {"path": path}
    _runtimes = found
    return found


def _expiry_of(url: str) -> float:
    try:
        return float(parse_qs(urlparse(url).query).get("expire", ["0"])[0])
    except (TypeError, ValueError):
        return 0.0


def _is_youtube_media_host(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return urlparse(url).scheme == "https" and (
        host.endswith(".googlevideo.com") or host.endswith(".youtube.com")
    )


def resolve(video_id: str) -> dict:
    """Best audio-only stream for a video: {url, headers, mime, duration}. Cached until expiry."""
    now = time.time()
    with _lock:
        hit = _cache.get(video_id)
        if hit and hit["expires"] - 60 > now:
            return hit

    try:
        import yt_dlp  # imported lazily: it's only needed for blocked songs
    except ImportError as exc:  # pragma: no cover - packaging problem
        raise StreamError("Direct playback isn't available in this build.") from exc

    opts = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "skip_download": True,
        "noplaylist": True,
        "cachedir": False,
        # Opus/webm plays everywhere Chromium does; m4a is the fallback.
        "format": "bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio",
        "js_runtimes": js_runtimes() or {"deno": {}},
        "socket_timeout": 15,
        "logger": _SilentLogger(),
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
    except Exception as exc:  # yt-dlp raises many types; keep the message short and generic
        msg = str(exc).lower()
        if "unable to download" in msg or "unable to connect" in msg or "timed out" in msg:
            raise StreamError("Couldn't reach YouTube. Check your internet connection.") from exc
        if "sign in to confirm your age" in msg or "age-restricted" in msg:
            raise StreamError("YouTube wants a sign-in to play this one (age-restricted).") from exc
        if "not a bot" in msg:
            raise StreamError("YouTube asked for a sign-in check. Try again in a bit.") from exc
        if "video unavailable" in msg or "private video" in msg or "has been removed" in msg:
            raise StreamError("This song is unavailable.") from exc
        if not js_runtimes():
            raise StreamError(
                "Couldn't unlock this song. Install Node.js 22+ or Deno, then try again."
            ) from exc
        raise StreamError("Couldn't get this song's audio from YouTube.") from exc

    url = info.get("url") if info else None
    if not url and info and info.get("requested_formats"):
        url = info["requested_formats"][0].get("url")
    if not url or not _is_youtube_media_host(url):
        raise StreamError("Couldn't get this song's audio from YouTube.")

    entry = {
        "url": url,
        "headers": {k: v for k, v in (info.get("http_headers") or {}).items() if k.lower() in {"user-agent", "accept", "accept-language", "origin", "referer"}},
        "mime": "audio/webm" if info.get("ext") == "webm" else "audio/mp4",
        "duration": info.get("duration") or 0,
        "expires": _expiry_of(url) or (now + 3600),
    }
    with _lock:
        _cache[video_id] = entry
        # Keep the cache small.
        if len(_cache) > 64:
            for k in sorted(_cache, key=lambda k: _cache[k]["expires"])[:16]:
                _cache.pop(k, None)
    return entry


def open_stream(video_id: str, range_header: Optional[str]):
    """Open the upstream audio, passing the player's Range through so seeking works."""
    entry = resolve(video_id)
    headers = dict(entry["headers"])
    if range_header and range_header.startswith("bytes=") and len(range_header) < 64:
        headers["Range"] = range_header
    resp = requests.get(entry["url"], headers=headers, stream=True, timeout=(10, 30), allow_redirects=False)
    if resp.status_code in (403, 410):
        # The link expired or was refused: resolve again once.
        resp.close()
        with _lock:
            _cache.pop(video_id, None)
        entry = resolve(video_id)
        resp = requests.get(entry["url"], headers=headers, stream=True, timeout=(10, 30), allow_redirects=False)
    if resp.status_code not in (200, 206):
        resp.close()
        raise StreamError("YouTube refused the audio stream.")
    return resp, entry


def iter_body(resp) -> Iterator[bytes]:
    try:
        for chunk in resp.iter_content(chunk_size=64 * 1024):
            if chunk:
                yield chunk
    finally:
        resp.close()
