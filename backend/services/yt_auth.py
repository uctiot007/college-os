import json
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

os.environ.setdefault("OAUTHLIB_RELAX_TOKEN_SCOPE", "1")

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from database import DATA_DIR
from services import secure_store
from services.oauth_client import (
    credentials_configured,
    get_client_config,
    get_project_id,
)

YT_TOKEN_PATH = DATA_DIR / "yt_token.json"  # encrypted in place on first read
YT_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly"]

_yt_lock = threading.Lock()
_yt_in_progress = False
_yt_last_error: Optional[str] = None
_yt_enable_url: Optional[str] = None
_yt_channel_name: Optional[str] = None

_yt_lib_cache: Optional[Tuple[float, Dict[str, Any]]] = None
_YT_CACHE_TTL = 15 * 60  # account library changes rarely; protect the daily API quota
_yt_creds_lock = threading.Lock()
_yt_cached_creds: Optional[Credentials] = None


def clear_yt_cache() -> None:
    global _yt_lib_cache
    _yt_lib_cache = None


def _parse_iso_duration(iso_str: str) -> str:
    m = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$", iso_str or "")
    if not m:
        return ""
    h = int(m.group(1) or 0)
    mins = int(m.group(2) or 0)
    secs = int(m.group(3) or 0)
    if h > 0:
        return f"{h}:{mins:02d}:{secs:02d}"
    return f"{mins}:{secs:02d}"


def _extract_http_error(exc: Exception) -> str:
    global _yt_enable_url
    msg = str(exc)
    url_match = re.search(
        r"https://console\.developers\.google\.com/apis/api/youtube\.googleapis\.com[^\s\"']+",
        msg,
    )
    if url_match:
        _yt_enable_url = url_match.group(0)
    if isinstance(exc, HttpError):
        if "accessNotConfigured" in msg or "YouTube Data API v3 has not been used" in msg:
            return "YouTube Data API v3 is disabled on your Google Cloud project. Enable it and click Retry Sync."
        return f"YouTube API error ({exc.status_code}): {exc.reason}"
    return msg


def get_yt_credentials() -> Optional[Credentials]:
    global _yt_cached_creds
    with _yt_creds_lock:
        creds = _yt_cached_creds
        if creds is None:
            info = secure_store.read_json(YT_TOKEN_PATH)
            if not info:
                return None
            try:
                creds = Credentials.from_authorized_user_info(info)
            except Exception:
                return None
            if not set(YT_SCOPES).issubset(set(creds.scopes or [])):
                return None
            _yt_cached_creds = creds

        if creds.valid:
            return creds
        if creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
                secure_store.write_json(YT_TOKEN_PATH, json.loads(creds.to_json()))
                return creds
            except Exception:
                _yt_cached_creds = None
                return None
        return None


def get_yt_channel_title(creds: Optional[Credentials]) -> Optional[str]:
    global _yt_channel_name, _yt_last_error, _yt_enable_url
    if not creds or not creds.valid:
        _yt_channel_name = None
        return None
    if _yt_channel_name:
        return _yt_channel_name
    try:
        yt = build("youtube", "v3", credentials=creds, cache_discovery=False)
        resp = yt.channels().list(part="snippet", mine=True).execute()
        items = resp.get("items", [])
        if items:
            _yt_channel_name = items[0].get("snippet", {}).get("title")
            _yt_last_error = None
            _yt_enable_url = None
            return _yt_channel_name
    except Exception as exc:
        _yt_last_error = _extract_http_error(exc)
    return None


def get_yt_auth_status() -> Dict[str, Any]:
    creds = get_yt_credentials()
    connected = bool(creds and creds.valid)
    channel = get_yt_channel_title(creds) if connected else None
    return {
        "connected": connected,
        "channel_title": channel,
        "credentials_configured": credentials_configured(),
        "project_id": get_project_id(),
        "auth_in_progress": _yt_in_progress,
        "last_error": _yt_last_error,
        "enable_api_url": _yt_enable_url,
    }


def _yt_flow_worker(client_config: dict) -> None:
    global _yt_in_progress, _yt_last_error, _yt_enable_url, _yt_channel_name, _yt_cached_creds
    try:
        flow = InstalledAppFlow.from_client_config(client_config, YT_SCOPES)
        creds = flow.run_local_server(
            host="127.0.0.1",
            port=0,
            open_browser=True,
            timeout_seconds=180,
            access_type="offline",
            prompt="select_account consent",
            success_message=(
                "YouTube Music connected to college-os! You may close this tab and return to the app."
            ),
        )
        secure_store.write_json(YT_TOKEN_PATH, json.loads(creds.to_json()))
        with _yt_creds_lock:
            _yt_cached_creds = creds
        clear_yt_cache()
        _yt_channel_name = None
        _yt_last_error = None
        _yt_enable_url = None
        get_yt_channel_title(creds)
    except Exception as exc:
        _yt_last_error = str(exc)
    finally:
        with _yt_lock:
            _yt_in_progress = False


def start_yt_oauth_login() -> Dict[str, Any]:
    global _yt_in_progress, _yt_last_error, _yt_enable_url
    client_config = get_client_config()
    if not client_config:
        _yt_last_error = "No Google OAuth client yet. Open Setup and add your client file."
        return {"status": "error", "connected": False, "message": _yt_last_error}

    existing = get_yt_credentials()
    if existing and existing.valid:
        return {"status": "connected", "connected": True, "message": "YouTube Music already connected."}

    with _yt_lock:
        if _yt_in_progress:
            return {
                "status": "pending",
                "connected": False,
                "message": "Google YouTube sign-in is already open in your browser.",
            }
        _yt_in_progress = True
        _yt_last_error = None
        _yt_enable_url = None

    threading.Thread(target=_yt_flow_worker, args=(client_config,), daemon=True).start()
    return {
        "status": "pending",
        "connected": False,
        "message": "Opened Google sign-in for YouTube Music in your browser.",
    }


def logout_yt() -> Dict[str, Any]:
    global _yt_channel_name, _yt_last_error, _yt_enable_url, _yt_cached_creds
    with _yt_creds_lock:
        _yt_cached_creds = None
    _yt_channel_name = None
    _yt_last_error = None
    _yt_enable_url = None
    clear_yt_cache()
    secure_store.delete(YT_TOKEN_PATH)
    return {"status": "logged_out", "connected": False}


def _batch_video_meta(yt, video_ids: List[str]) -> Dict[str, Dict[str, str]]:
    """Fetch categoryId and duration for any number of video IDs."""
    meta: Dict[str, Dict[str, str]] = {}
    for i in range(0, len(video_ids), 50):
        chunk = video_ids[i : i + 50]
        if not chunk:
            continue
        resp = yt.videos().list(part="snippet,contentDetails", id=",".join(chunk)).execute()
        for v in resp.get("items", []):
            meta[v["id"]] = {
                "category_id": v.get("snippet", {}).get("categoryId", ""),
                "duration": _parse_iso_duration(v.get("contentDetails", {}).get("duration", "")),
                "channel": (v.get("snippet", {}).get("channelTitle") or "").replace(" - Topic", "").strip(),
            }
    return meta


def _fetch_all_playlist_items(yt, playlist_id: str) -> List[Dict[str, Any]]:
    """Paginate through all pages of a YouTube playlist with no upper limit."""
    items: List[Dict[str, Any]] = []
    page_token: Optional[str] = None
    while True:
        req = yt.playlistItems().list(
            part="snippet,contentDetails",
            playlistId=playlist_id,
            maxResults=50,
            pageToken=page_token,
        )
        resp = req.execute()
        items.extend(resp.get("items", []))
        page_token = resp.get("nextPageToken")
        if not page_token:
            break
    return items


def _fetch_all_user_playlists(yt) -> List[Dict[str, Any]]:
    """Paginate through all user playlists with no upper limit."""
    playlists: List[Dict[str, Any]] = []
    page_token: Optional[str] = None
    while True:
        resp = yt.playlists().list(
            part="snippet,contentDetails",
            mine=True,
            maxResults=50,
            pageToken=page_token,
        ).execute()
        playlists.extend(resp.get("items", []))
        page_token = resp.get("nextPageToken")
        if not page_token:
            break
    return playlists


def fetch_yt_account_library(force_refresh: bool = False, cached_only: bool = False) -> Dict[str, Any]:
    """
    Fetch ONLY YouTube Music items for the connected Google account:
      - Liked Music via playlistId='LM' (never YouTube Shorts / non-music likes)
      - Music Playlists only (playlists containing Music categoryId='10' tracks)
    """
    global _yt_last_error, _yt_enable_url, _yt_lib_cache
    creds = get_yt_credentials()
    if not creds:
        return {"yt_playlists": [], "yt_likes": [], "error": None}

    if not force_refresh and _yt_lib_cache is not None:
        ts, cached_val = _yt_lib_cache
        if cached_only or time.time() - ts < _YT_CACHE_TTL:
            return cached_val
    if cached_only and not force_refresh:
        # Never spend API quota on background refreshes (e.g. after each played track).
        return {"yt_playlists": [], "yt_likes": [], "error": None, "stale": True}

    yt_playlists: List[Dict[str, Any]] = []
    yt_likes: List[Dict[str, Any]] = []
    try:
        yt = build("youtube", "v3", credentials=creds, cache_discovery=False)

        # 1. Fetch ALL user playlists and keep ONLY Music playlists (containing categoryId == "10")
        for item in _fetch_all_user_playlists(yt):
            pid = item.get("id")
            if not pid:
                continue
            sn = item.get("snippet", {})
            track_count = item.get("contentDetails", {}).get("itemCount", 0)
            if track_count == 0:
                continue

            # Sample first 5 items to verify this is a Music playlist (categoryId == "10")
            is_music_playlist = False
            try:
                sample_resp = yt.playlistItems().list(
                    part="contentDetails", playlistId=pid, maxResults=5
                ).execute()
                sample_vids = [
                    it.get("contentDetails", {}).get("videoId")
                    for it in sample_resp.get("items", [])
                    if it.get("contentDetails", {}).get("videoId")
                ]
                if sample_vids:
                    vmeta = _batch_video_meta(yt, sample_vids)
                    is_music_playlist = any(
                        m.get("category_id") == "10" for m in vmeta.values()
                    )
            except Exception:
                is_music_playlist = False

            if not is_music_playlist:
                continue

            thumbs = sn.get("thumbnails", {})
            thumb = (
                thumbs.get("high", {}).get("url")
                or thumbs.get("medium", {}).get("url")
                or thumbs.get("default", {}).get("url")
                or ""
            )
            yt_playlists.append({
                "browse_id": f"VL{pid}",
                "playlist_id": pid,
                "name": sn.get("title", "YouTube Music Playlist"),
                "description": sn.get("description", ""),
                "track_count": track_count,
                "cover_url": thumb,
            })

        # 2. Fetch ALL tracks in YouTube Music "Liked Music" auto-playlist (playlistId="LM")
        lm_items = _fetch_all_playlist_items(yt, "LM")
        lm_vids = [
            it.get("contentDetails", {}).get("videoId") or it.get("snippet", {}).get("resourceId", {}).get("videoId")
            for it in lm_items
        ]
        lm_vids = [v for v in lm_vids if v]
        lm_meta = _batch_video_meta(yt, lm_vids)

        for it in lm_items:
            sn = it.get("snippet", {})
            vid = (
                it.get("contentDetails", {}).get("videoId")
                or sn.get("resourceId", {}).get("videoId")
            )
            if not vid:
                continue
            title = sn.get("title", "Liked Track")
            if title in ("Deleted video", "Private video"):
                continue
            vinfo = lm_meta.get(vid, {})

            thumbs = sn.get("thumbnails", {})
            thumb = (
                thumbs.get("high", {}).get("url")
                or thumbs.get("medium", {}).get("url")
                or thumbs.get("default", {}).get("url")
                or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            )
            artist = (
                vinfo.get("channel")
                or sn.get("videoOwnerChannelTitle")
                or sn.get("channelTitle")
                or "YouTube Music"
            ).replace(" - Topic", "").strip()

            yt_likes.append({
                "kind": "song",
                "video_id": vid,
                "title": title,
                "artist": artist,
                "album": "Liked Music",
                "duration": vinfo.get("duration", ""),
                "thumbnail": thumb,
            })

        _yt_last_error = None
        _yt_enable_url = None
        res = {"yt_playlists": yt_playlists, "yt_likes": yt_likes, "error": None}
        _yt_lib_cache = (time.time(), res)
        return res
    except Exception as exc:
        err = _extract_http_error(exc)
        _yt_last_error = err
        return {"yt_playlists": yt_playlists, "yt_likes": yt_likes, "error": err}


def fetch_yt_playlist_collection(playlist_id: str) -> Optional[Dict[str, Any]]:
    """Fetch a user's YouTube Music playlist (including LM or private playlists)."""
    creds = get_yt_credentials()
    if not creds:
        return None
    try:
        yt = build("youtube", "v3", credentials=creds, cache_discovery=False)
        pl_title = "Liked Music" if playlist_id == "LM" else "Playlist"
        pl_cover = ""
        if playlist_id != "LM":
            meta_resp = yt.playlists().list(part="snippet,contentDetails", id=playlist_id).execute()
            pl_items = meta_resp.get("items", [])
            if not pl_items:
                return None
            pl_sn = pl_items[0].get("snippet", {})
            pl_title = pl_sn.get("title", "Playlist")
            pl_thumbs = pl_sn.get("thumbnails", {})
            pl_cover = (
                pl_thumbs.get("high", {}).get("url")
                or pl_thumbs.get("medium", {}).get("url")
                or pl_thumbs.get("default", {}).get("url")
                or ""
            )

        raw_items = _fetch_all_playlist_items(yt, playlist_id)
        vids = [
            it.get("contentDetails", {}).get("videoId") or it.get("snippet", {}).get("resourceId", {}).get("videoId")
            for it in raw_items
        ]
        vmeta = _batch_video_meta(yt, [v for v in vids if v])

        tracks: List[Dict[str, Any]] = []
        for it in raw_items:
            sn = it.get("snippet", {})
            vid = sn.get("resourceId", {}).get("videoId") or it.get("contentDetails", {}).get("videoId")
            if not vid:
                continue
            title = sn.get("title", "Track")
            if title in ("Deleted video", "Private video"):
                continue
            vinfo = vmeta.get(vid, {})
            owner = (
                vinfo.get("channel")
                or sn.get("videoOwnerChannelTitle")
                or sn.get("channelTitle")
                or "YouTube Music"
            ).replace(" - Topic", "").strip()
            thumbs = sn.get("thumbnails", {})
            thumb = (
                thumbs.get("high", {}).get("url")
                or thumbs.get("medium", {}).get("url")
                or thumbs.get("default", {}).get("url")
                or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            )
            tracks.append({
                "kind": "song",
                "video_id": vid,
                "title": title,
                "artist": owner,
                "album": pl_title,
                "duration": vinfo.get("duration", ""),
                "thumbnail": thumb,
            })

        return {
            "browse_id": f"VL{playlist_id}",
            "title": pl_title,
            "subtitle": f"{len(tracks)} tracks • YouTube Music",
            "thumbnail": pl_cover or (tracks[0]["thumbnail"] if tracks else ""),
            "tracks": tracks,
        }
    except Exception:
        return None
