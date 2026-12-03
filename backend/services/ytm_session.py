"""YouTube Music account session (signed in on music.youtube.com itself).

This is separate from the Google sign-in used for Classroom and Gmail, so music can use a
different Google account. Google only allows sign-in inside a real browser, so the user signs in
at music.youtube.com in their own browser and pastes that tab's Cookie header into the app.

Requests then go to YouTube Music's own web API with the standard SAPISIDHASH authorization, so
"Liked music" is YouTube Music's list (browse VLLM), not every video liked on youtube.com.
The cookie is a full account session: it is stored encrypted and never leaves this machine
except to music.youtube.com.
"""
from __future__ import annotations

import hashlib
import re
import threading
import time
from typing import Any, Dict, List, Optional

import requests

from database import DATA_DIR
from services import secure_store

SESSION_PATH = DATA_DIR / "ytm_session.json"  # encrypted (COSv1)
ORIGIN = "https://music.youtube.com"
YTM_BASE = f"{ORIGIN}/youtubei/v1"
_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
CLIENT_VERSION = "1.20241118.01.00"

# Cookies YouTube needs for an authenticated request. Anything else is dropped before storing.
_KEEP_PREFIXES = ("SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO", "__Secure-", "PREF", "VISITOR_INFO1_LIVE", "YSC")

_lock = threading.Lock()
_session: Optional[Dict[str, Any]] = None
_loaded = False
_last_error: Optional[str] = None
_lib_cache: Optional[tuple[float, Dict[str, Any]]] = None
_LIB_TTL = 10 * 60


class SessionExpired(Exception):
    pass


# --------------------------------------------------------------------------- cookie helpers

def parse_cookie_header(raw: str) -> Dict[str, str]:
    raw = (raw or "").strip()
    if raw.lower().startswith("cookie:"):
        raw = raw[7:]
    jar: Dict[str, str] = {}
    for part in raw.split(";"):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k, v = k.strip(), v.strip()
        if k and v:
            jar[k] = v
    return jar


_COOKIE_TOKEN = re.compile(r"^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$")
_COOKIE_VALUE = re.compile(r"^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$")


def clean_cookie(raw: str) -> str:
    jar = parse_cookie_header(raw)
    # Only well-formed cookie names and values: no line breaks or other characters that could
    # smuggle extra headers into the request to Google.
    kept = {
        k: v
        for k, v in jar.items()
        if k.startswith(_KEEP_PREFIXES) and _COOKIE_TOKEN.match(k) and _COOKIE_VALUE.match(v)
    }
    return "; ".join(f"{k}={v}" for k, v in sorted(kept.items()))


def sapisid_from(cookie: str) -> Optional[str]:
    jar = parse_cookie_header(cookie)
    return jar.get("SAPISID") or jar.get("__Secure-3PAPISID")


def sapisid_hash(sapisid: str, origin: str = ORIGIN, now: Optional[int] = None) -> str:
    epoch = int(now if now is not None else time.time())
    digest = hashlib.sha1(f"{epoch} {sapisid} {origin}".encode()).hexdigest()
    return f"SAPISIDHASH {epoch}_{digest}"


def auth_headers(cookie: str) -> Dict[str, str]:
    sapisid = sapisid_from(cookie)
    if not sapisid:
        raise SessionExpired("The YouTube Music cookie has no SAPISID. Sign in again.")
    return {
        "User-Agent": _UA,
        "Origin": ORIGIN,
        "Referer": f"{ORIGIN}/",
        "X-Origin": ORIGIN,
        "X-Goog-AuthUser": "0",
        "X-Youtube-Client-Name": "67",
        "X-Youtube-Client-Version": CLIENT_VERSION,
        "Cookie": cookie,
        "Authorization": sapisid_hash(sapisid),
        "Content-Type": "application/json",
    }


def _context() -> Dict[str, Any]:
    return {"client": {"clientName": "WEB_REMIX", "clientVersion": CLIENT_VERSION, "hl": "en", "gl": "US"}}


# --------------------------------------------------------------------------- storage

def _load() -> Optional[Dict[str, Any]]:
    global _session, _loaded
    with _lock:
        if not _loaded:
            data = secure_store.read_json(SESSION_PATH)
            _session = data if isinstance(data, dict) and data.get("cookie") else None
            _loaded = True
        return _session


def _save(data: Optional[Dict[str, Any]]) -> None:
    global _session, _loaded, _lib_cache
    with _lock:
        _session = data
        _loaded = True
        _lib_cache = None
    if data:
        secure_store.write_json(SESSION_PATH, data)
    else:
        secure_store.delete(SESSION_PATH)


def is_signed_in() -> bool:
    return _load() is not None


def status() -> Dict[str, Any]:
    s = _load()
    return {
        "signed_in": bool(s),
        "account_name": (s or {}).get("account_name"),
        "account_handle": (s or {}).get("account_handle"),
        "account_photo": (s or {}).get("account_photo"),
        "last_error": _last_error,
    }


# --------------------------------------------------------------------------- API calls

def _post(endpoint: str, body: Dict[str, Any], cookie: Optional[str] = None, timeout: int = 10) -> Dict[str, Any]:
    if cookie is None:
        s = _load()
        if not s:
            raise SessionExpired("Not signed in to YouTube Music.")
        cookie = s["cookie"]
    payload = {"context": _context(), **body}
    resp = requests.post(
        f"{YTM_BASE}/{endpoint}{'&' if '?' in endpoint else '?'}prettyPrint=false",
        json=payload,
        headers=auth_headers(cookie),
        timeout=timeout,
    )
    if resp.status_code in (401, 403):
        raise SessionExpired("YouTube Music signed you out. Sign in again.")
    resp.raise_for_status()
    return resp.json()


def _find_all(node: Any, key: str) -> List[Any]:
    out: List[Any] = []
    stack = [node]
    while stack:
        cur = stack.pop()
        if isinstance(cur, dict):
            for k, v in cur.items():
                if k == key:
                    out.append(v)
                if isinstance(v, (dict, list)):
                    stack.append(v)
        elif isinstance(cur, list):
            stack.extend(reversed(cur))
    return out


def _text(obj: Any) -> Optional[str]:
    if not isinstance(obj, dict):
        return None
    if "simpleText" in obj:
        return obj["simpleText"]
    runs = obj.get("runs")
    if isinstance(runs, list):
        return "".join(r.get("text", "") for r in runs) or None
    return None


def parse_account_menu(data: Dict[str, Any]) -> Dict[str, Optional[str]]:
    headers = _find_all(data, "activeAccountHeaderRenderer")
    if not headers:
        return {"account_name": None, "account_handle": None, "account_photo": None}
    h = headers[0]
    thumbs = (h.get("accountPhoto") or {}).get("thumbnails") or []
    return {
        "account_name": _text(h.get("accountName")),
        "account_handle": _text(h.get("channelHandle")),
        "account_photo": thumbs[-1].get("url") if thumbs else None,
    }


def sign_in(raw_cookie: str) -> Dict[str, Any]:
    """Validate a cookie by asking YouTube Music who it belongs to, then store it."""
    global _last_error
    cookie = clean_cookie(raw_cookie)
    if not sapisid_from(cookie):
        _last_error = None
        return {"ok": False, "message": "That cookie has no SAPISID. Copy it from music.youtube.com while signed in."}
    try:
        data = _post("account/account_menu", {}, cookie=cookie)
    except SessionExpired:
        return {"ok": False, "message": "YouTube Music did not accept that sign-in. Try again."}
    except Exception as exc:  # network etc.
        # Name the kind of failure only: the exception text can contain the cookie itself.
        return {"ok": False, "message": f"Could not reach YouTube Music ({type(exc).__name__}). Check your connection and try again."}
    info = parse_account_menu(data)
    if not info["account_name"]:
        return {"ok": False, "message": "That cookie is not signed in to YouTube Music."}
    _save({"cookie": cookie, **info, "signed_in_at": int(time.time())})
    _last_error = None
    return {"ok": True, **status()}


def sign_out() -> Dict[str, Any]:
    global _last_error
    _save(None)
    _last_error = None
    return status()


# --------------------------------------------------------------------------- library

def _continuation_token(data: Dict[str, Any]) -> Optional[str]:
    for c in _find_all(data, "continuationCommand"):
        if isinstance(c, dict) and c.get("token"):
            return c["token"]
    for c in _find_all(data, "nextContinuationData"):
        if isinstance(c, dict) and c.get("continuation"):
            return c["continuation"]
    return None


def _browse_all(browse_id: str, item_key: str, max_pages: int = 40) -> List[Dict[str, Any]]:
    from services.ytmusic import _parse_responsive_item, _parse_two_row_item  # shared parsers

    parse = _parse_responsive_item if item_key == "musicResponsiveListItemRenderer" else _parse_two_row_item
    data = _post("browse", {"browseId": browse_id})
    items: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def collect(page: Dict[str, Any]) -> int:
        added = 0
        for raw in _find_all(page, item_key):
            parsed = parse({item_key: raw})
            if not parsed:
                continue
            key = parsed.get("video_id") or parsed.get("browse_id") or ""
            if not key or key in seen:
                continue
            seen.add(key)
            items.append(parsed)
            added += 1
        return added

    collect(data)
    token = _continuation_token(data)
    for _ in range(max_pages):
        if not token:
            break
        enc = requests.utils.quote(token, safe="")
        page = _post(f"browse?ctoken={enc}&continuation={enc}&type=next", {})
        if collect(page) == 0:
            break
        nxt = _continuation_token(page)
        token = nxt if nxt != token else None
    return items


def liked_songs() -> List[Dict[str, Any]]:
    tracks = [t for t in _browse_all("VLLM", "musicResponsiveListItemRenderer") if t.get("video_id")]
    for t in tracks:
        t.setdefault("album", "Liked Music")
        t["kind"] = "song"
    return tracks


def library_playlists() -> List[Dict[str, Any]]:
    out = []
    for p in _browse_all("FEmusic_liked_playlists", "musicTwoRowItemRenderer", max_pages=20):
        bid = p.get("browse_id") or ""
        if not bid.startswith("VL") or bid == "VLLM":
            continue  # skip "New playlist" tiles and Liked Music itself
        out.append({
            "id": bid[2:],
            "browse_id": bid,
            "title": p.get("title", "Playlist"),
            "description": p.get("subtitle", ""),
            "track_count": 0,
            "cover_url": p.get("thumbnail", ""),
        })
    return out


def fetch_library(force_refresh: bool = False, cached_only: bool = False) -> Dict[str, Any]:
    """Liked Music and library playlists from the signed-in YouTube Music account."""
    global _lib_cache, _last_error
    if not is_signed_in():
        return {"yt_playlists": [], "yt_likes": [], "error": None}
    if _lib_cache and not force_refresh:
        ts, cached = _lib_cache
        if cached_only or time.time() - ts < _LIB_TTL:
            return cached
    if cached_only:
        return {"yt_playlists": [], "yt_likes": [], "error": None, "stale": True}
    try:
        res = {"yt_likes": liked_songs(), "yt_playlists": library_playlists(), "error": None}
        _lib_cache = (time.time(), res)
        _last_error = None
        return res
    except SessionExpired as exc:
        _last_error = str(exc)
        return {"yt_playlists": [], "yt_likes": [], "error": _last_error}
    except Exception as exc:
        _last_error = f"YouTube Music library failed to load ({type(exc).__name__})."
        return {"yt_playlists": [], "yt_likes": [], "error": _last_error}


def collection(browse_id: str) -> Optional[Dict[str, Any]]:
    """A private playlist (or Liked Music) as the signed-in account sees it."""
    if not is_signed_in():
        return None
    bid = browse_id if browse_id.startswith("VL") else f"VL{browse_id}"
    try:
        tracks = [t for t in _browse_all(bid, "musicResponsiveListItemRenderer") if t.get("video_id")]
    except Exception:
        return None
    title = "Liked Music" if bid == "VLLM" else "Playlist"
    if bid != "VLLM":
        for p in (_lib_cache[1]["yt_playlists"] if _lib_cache else []):
            if p["browse_id"] == bid:
                title = p["title"]
                break
    return {
        "browse_id": bid,
        "title": title,
        "subtitle": f"{len(tracks)} songs",
        "thumbnail": tracks[0].get("thumbnail", "") if tracks else "",
        "tracks": tracks,
    }
