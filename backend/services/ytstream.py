"""Direct audio for every YouTube Music song, the way Noir does it (yt-dlp + a JS runtime).

Approach and format selection adapted from Noir (https://github.com/jfreddin/noir),
MIT License, Copyright (c) 2026 Sung contributors.

The song's audio stream is resolved with yt-dlp and played through a plain <audio> element,
proxied through this local backend. YouTube's embedded player is only a backup now, so songs
whose uploader blocks embedding (errors 101/150) play too.

yt-dlp needs a JavaScript runtime (deno, node >= 22 or bun) to unlock YouTube's streams. The
first one found on this computer is used; COLLEGE_OS_JS_RUNTIME=<name>:<path> overrides it.
"""

from __future__ import annotations

import os
import re
import shutil
import threading
import time
from pathlib import Path
from typing import Iterator, Optional
from urllib.parse import parse_qs, urlparse

import requests

_cache: dict[str, dict] = {}
CHUNK_BYTES = 4 * 1024 * 1024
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


def audio_format(fallback: bool = False) -> str:
    """AAC/m4a first: every webview plays it (the Mac's WebKit is picky about webm), and it's
    the format YouTube serves fastest. The retry swaps the order, so it genuinely asks YouTube
    for something else. (Same idea as Noir, MIT.)"""
    # AAC (m4a) plays in every webview, the Mac's WebKit included; Opus/webm doesn't on older Macs.
    containers = ("[ext=webm]", "[ext=m4a]") if fallback else ("[ext=m4a]", "[acodec^=mp4a]", "[ext=webm]")
    # Plain https files only: some songs also come as HLS playlists or DASH fragments, which a
    # plain <audio> element behind the local proxy can't open.
    plain = "[protocol=https]"
    return "/".join(
        [f"bestaudio{c}{plain}" for c in containers]
        + [f"bestaudio{plain}", f"best{plain}[vcodec!=none][height<=360]", "bestaudio"]
    )


# For the download backup: any format and any protocol (yt-dlp joins HLS/DASH pieces itself),
# AAC first because it plays everywhere.
DOWNLOAD_FORMAT = "/".join(
    [
        "bestaudio[ext=m4a]",
        "bestaudio[acodec^=mp4a]",
        "best[ext=mp4][vcodec!=none][height<=360]",
        "bestaudio[ext=mp3]",
        "bestaudio[ext=webm]",
        "bestaudio",
        "best[height<=480]",
        "best",
    ]
)
DOWNLOAD_MAX_BYTES = 80 * 1024 * 1024
DOWNLOAD_KEEP_BYTES = 400 * 1024 * 1024
_MIME_BY_EXT = {
    "m4a": "audio/mp4",
    "mp4": "video/mp4",
    "aac": "audio/aac",
    "mp3": "audio/mpeg",
    "webm": "audio/webm",
    "weba": "audio/webm",
    "opus": "audio/ogg",
    "ogg": "audio/ogg",
    "oga": "audio/ogg",
    "wav": "audio/wav",
    "flac": "audio/flac",
    "ts": "video/mp2t",
    "3gp": "video/3gpp",
}


def mime_for(path: Path) -> str:
    return _MIME_BY_EXT.get(path.suffix.lstrip(".").lower(), "application/octet-stream")


def _downloads_dir() -> Path:
    path = _cache_dir().parent / "song-cache"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _downloaded(video_id: str) -> Optional[Path]:
    for p in _downloads_dir().glob(f"{video_id}.*"):
        if p.suffix not in (".part", ".ytdl", ".temp") and p.is_file() and p.stat().st_size > 0:
            return p
    return None


def _trim_downloads() -> None:
    files = sorted(
        (p for p in _downloads_dir().iterdir() if p.is_file()),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    total = 0
    for p in files:
        total += p.stat().st_size
        if total > DOWNLOAD_KEEP_BYTES:
            try:
                p.unlink()
            except OSError:
                pass


_download_locks: dict[str, threading.Lock] = {}


def download(video_id: str) -> Path:
    """The backup when the player can't open a streamed format: yt-dlp fetches the whole song
    (whatever its format or protocol) into a local cache, and the app plays the saved file.
    This is how Noir plays everything."""
    with _lock:
        lock = _download_locks.setdefault(video_id, threading.Lock())
    with lock:
        hit = _downloaded(video_id)
        if hit:
            os.utime(hit)
            return hit
        try:
            import yt_dlp
        except ImportError as exc:  # pragma: no cover
            raise StreamError("Direct playback isn't available in this build.") from exc
        cookie = _signed_in_cookie()
        last_exc: Optional[Exception] = None
        for use_cookie in ([False, True] if cookie else [False]):
            cookiefile = _write_cookie_file(cookie) if (use_cookie and cookie) else None
            opts = {
                "quiet": True,
                "no_warnings": True,
                "noprogress": True,
                "noplaylist": True,
                "cachedir": str(_cache_dir()),
                "format": DOWNLOAD_FORMAT,
                "js_runtimes": js_runtimes() or {"deno": {}},
                "socket_timeout": 18,
                "retries": 3,
                "fragment_retries": 3,
                "extractor_retries": 2,
                "concurrent_fragment_downloads": 4,
                "max_filesize": DOWNLOAD_MAX_BYTES,
                "outtmpl": str(_downloads_dir() / f"{video_id}.%(ext)s"),
                "overwrites": True,
                "logger": _SilentLogger(),
            }
            if cookiefile:
                opts["cookiefile"] = cookiefile
            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    ydl.extract_info(f"https://music.youtube.com/watch?v={video_id}", download=True)
                hit = _downloaded(video_id)
                if hit:
                    _trim_downloads()
                    return hit
            except Exception as exc:
                last_exc = exc
            finally:
                if cookiefile:
                    try:
                        os.remove(cookiefile)
                    except OSError:
                        pass
        raise StreamError(_friendly(last_exc) if last_exc else "Couldn't download this song from YouTube.")


def _cache_dir() -> Path:
    base = os.environ.get("COLLEGE_OS_DATA_DIR") or str(Path.home() / ".college-os")
    path = Path(base).expanduser() / "yt-dlp-cache"
    path.mkdir(parents=True, exist_ok=True)
    return path


_inflight: dict[str, threading.Event] = {}
# Background resolves (hover, upcoming songs) run a few at a time, never a flood.
_prefetch_slots = threading.BoundedSemaphore(3)


def warm_up() -> None:
    """Load yt-dlp and find the JS runtime in the background at launch, so the first song
    doesn't pay for it."""

    def run():
        try:
            import yt_dlp  # noqa: F401

            js_runtimes()
        except Exception:
            pass

    threading.Thread(target=run, name="ytstream-warmup", daemon=True).start()


def prefetch(video_ids) -> None:
    """Resolve upcoming songs in the background so pressing Next starts at once."""

    def run(ids):
        for vid in ids:
            with _prefetch_slots:
                try:
                    resolve(vid)
                except Exception:
                    pass

    ids = [v for v in video_ids if v not in _cache][:3]
    if ids:
        threading.Thread(target=run, args=(ids,), name="ytstream-prefetch", daemon=True).start()


def _write_cookie_file(cookie: str) -> str:
    """The signed-in YouTube Music cookie as a private Netscape cookies.txt for yt-dlp."""
    import tempfile

    fd, path = tempfile.mkstemp(prefix="cos-ytm-", suffix=".txt")
    expires = int(time.time()) + 3600
    lines = ["# Netscape HTTP Cookie File"]
    for part in cookie.split(";"):
        name, sep, value = part.strip().partition("=")
        if sep and name:
            lines.append(f".youtube.com\tTRUE\t/\tTRUE\t{expires}\t{name}\t{value}")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path


def _signed_in_cookie() -> Optional[str]:
    try:
        from services import ytm_session

        session = ytm_session._load()
        return session.get("cookie") if session else None
    except Exception:
        return None


def _friendly(exc: Exception) -> str:
    msg = str(exc).lower()
    if "unable to download" in msg or "unable to connect" in msg or "timed out" in msg:
        return "Couldn't reach YouTube. Check your internet connection."
    if "sign in to confirm your age" in msg or "age-restricted" in msg:
        return "YouTube wants a sign-in to play this one (age-restricted). Sign in to YouTube Music in Settings."
    if "not a bot" in msg:
        return "YouTube asked for a sign-in check. Sign in to YouTube Music in Settings, or try again in a bit."
    if "video unavailable" in msg or "private video" in msg or "has been removed" in msg:
        return "This song is unavailable."
    if not js_runtimes():
        return "Couldn't unlock this song. Install Node.js 22+ or Deno, then try again."
    return "Couldn't get this song's audio from YouTube."


def _extract(video_id: str, fallback: bool, cookiefile: Optional[str]) -> dict:
    import yt_dlp  # imported lazily: it's heavy and only needed when a song plays

    opts = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "skip_download": True,
        "noplaylist": True,
        # Caching YouTube's player script and its solved challenges saves seconds per song.
        "cachedir": str(_cache_dir()),
        "format": audio_format(fallback),
        "js_runtimes": js_runtimes() or {"deno": {}},
        "socket_timeout": 18,
        "retries": 2,
        "extractor_retries": 2,
        "logger": _SilentLogger(),
    }
    if cookiefile:
        opts["cookiefile"] = cookiefile
    with yt_dlp.YoutubeDL(opts) as ydl:
        # The YouTube Music address, like Noir: songs resolve as music, not as videos.
        return ydl.extract_info(f"https://music.youtube.com/watch?v={video_id}", download=False) or {}


def resolve(video_id: str, alt: bool = False) -> dict:
    """Best audio-only stream for a song: {url, headers, mime, duration}. Cached until expiry.

    Tries anonymously, then with the other container, then (if signed in to YouTube Music
    in the app) with that sign-in, which unlocks age-restricted and account-only songs."""
    now = time.time()
    key = video_id + (":alt" if alt else "")
    with _lock:
        hit = _cache.get(key)
        if hit and hit["expires"] - 60 > now:
            return hit

    # If the same song is already being resolved (say, by a prefetch), wait for that instead.
    with _lock:
        waiting = _inflight.get(key)
        if waiting is None:
            _inflight[key] = threading.Event()
    if waiting is not None:
        waiting.wait(timeout=45)
        with _lock:
            hit = _cache.get(key)
        if hit:
            return hit
        return resolve(video_id, alt)
    try:
        return _resolve_now(video_id, now, alt)
    finally:
        with _lock:
            done = _inflight.pop(key, None)
        if done:
            done.set()


def _resolve_now(video_id: str, now: float, alt: bool = False) -> dict:
    try:
        import yt_dlp  # noqa: F401
    except ImportError as exc:  # pragma: no cover - packaging problem
        raise StreamError("Direct playback isn't available in this build.") from exc

    # alt=True: the player couldn't open the first pick, so start from the other container.
    attempts = [(True, False), (False, False)] if alt else [(False, False), (True, False)]
    cookie = _signed_in_cookie()
    if cookie:
        attempts.append((False, True))
    info: dict = {}
    url = None
    last_exc: Optional[Exception] = None
    for fallback, use_cookie in attempts:
        cookiefile = _write_cookie_file(cookie) if (use_cookie and cookie) else None
        try:
            info = _extract(video_id, fallback, cookiefile)
            url = info.get("url")
            if not url and info.get("requested_formats"):
                url = info["requested_formats"][0].get("url")
            if url and _is_youtube_media_host(url):
                break
            url = None
        except Exception as exc:  # yt-dlp raises many types
            last_exc = exc
            if "unable to connect" in str(exc).lower():
                break  # offline: no point trying again
        finally:
            if cookiefile:
                try:
                    os.remove(cookiefile)
                except OSError:
                    pass
    if not url:
        raise StreamError(_friendly(last_exc) if last_exc else "Couldn't get this song's audio from YouTube.")

    entry = {
        "url": url,
        "headers": {k: v for k, v in (info.get("http_headers") or {}).items() if k.lower() in {"user-agent", "accept", "accept-language", "origin", "referer"}},
        "mime": "audio/webm" if info.get("ext") == "webm" else ("video/mp4" if (info.get("vcodec") or "none") != "none" else "audio/mp4"),
        "duration": info.get("duration") or 0,
        "expires": _expiry_of(url) or (now + 3600),
    }
    with _lock:
        _cache[video_id + (":alt" if alt else "")] = entry
        if len(_cache) > 64:
            for k in sorted(_cache, key=lambda k: _cache[k]["expires"])[:16]:
                _cache.pop(k, None)
    return entry


def open_stream(video_id: str, range_header: Optional[str], alt: bool = False):
    """Open the upstream audio, passing the player's Range through so seeking works."""
    entry = resolve(video_id, alt)
    headers = dict(entry["headers"])
    if range_header and len(range_header) < 64:
        m = re.fullmatch(r"bytes=(\d+)-(\d*)", range_header.strip())
        if m:
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else start + CHUNK_BYTES - 1
            # YouTube refuses or throttles open-ended requests for whole files, so ask in
            # pieces; the player simply asks for the next piece.
            headers["Range"] = f"bytes={start}-{min(end, start + CHUNK_BYTES - 1)}"
    resp = requests.get(entry["url"], headers=headers, stream=True, timeout=(10, 30), allow_redirects=False)
    if resp.status_code in (403, 410):
        # The link expired or was refused: resolve again once.
        resp.close()
        with _lock:
            _cache.pop(video_id + (":alt" if alt else ""), None)
        entry = resolve(video_id, alt)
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
