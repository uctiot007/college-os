import re
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple
import requests

YTM_BASE = "https://music.youtube.com/youtubei/v1"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Origin": "https://music.youtube.com",
    "Referer": "https://music.youtube.com/",
}
CONTEXT = {
    "client": {
        "clientName": "WEB_REMIX",
        "clientVersion": "1.20241118.01.00",
        "hl": "en",
        "gl": "US",
    }
}

FILTER_PARAMS = {
    "songs": "EgWKAQIIAWoKEAoQAxAEEAkQBQ%3D%3D",
    "videos": "EgWKAQIQAWoKEAoQAxAEEAkQBQ%3D%3D",
    "albums": "EgWKAQIYAWoKEAoQAxAEEAkQBQ%3D%3D",
    "playlists": "EgWKAQIoAWoKEAoQAxAEEAkQBQ%3D%3D",
}

_cache: "OrderedDict[str, Tuple[float, Any]]" = OrderedDict()
CACHE_TTL = 180
CACHE_MAX_ENTRIES = 256  # bounded: one entry per search would otherwise grow forever


def _cached_get(key: str) -> Optional[Any]:
    if key in _cache:
        ts, val = _cache[key]
        if time.time() - ts < CACHE_TTL:
            _cache.move_to_end(key)
            return val
        del _cache[key]
    return None


def _cached_set(key: str, val: Any) -> Any:
    _cache[key] = (time.time(), val)
    _cache.move_to_end(key)
    while len(_cache) > CACHE_MAX_ENTRIES:
        _cache.popitem(last=False)
    return val


def _runs_text(obj: Optional[dict]) -> str:
    if not obj:
        return ""
    return "".join(r.get("text", "") for r in obj.get("runs", []))


def _pick_thumb(thumbs: List[dict]) -> str:
    if not thumbs:
        return ""
    return thumbs[-1].get("url", "") or thumbs[0].get("url", "")


def _extract_duration(text: str) -> Optional[str]:
    m = re.search(r"\b(\d{1,2}:)?\d{1,2}:\d{2}\b", text or "")
    return m.group(0) if m else None


def _parse_responsive_item(item: dict) -> Optional[Dict[str, Any]]:
    r = item.get("musicResponsiveListItemRenderer")
    if not r:
        return None

    nav = r.get("navigationEndpoint") or {}
    watch = nav.get("watchEndpoint") or {}
    browse = nav.get("browseEndpoint") or {}
    playlist_data = r.get("playlistItemData") or {}

    video_id = playlist_data.get("videoId") or watch.get("videoId")
    browse_id = browse.get("browseId")

    cols = r.get("flexColumns", [])
    title = ""
    subtitle_raw = ""
    if len(cols) >= 1:
        title = _runs_text(cols[0].get("musicResponsiveListItemFlexColumnRenderer", {}).get("text"))
    if len(cols) >= 2:
        subtitle_raw = _runs_text(cols[1].get("musicResponsiveListItemFlexColumnRenderer", {}).get("text"))

    # Also check overlay play button for videoId / playlistId
    overlay_watch = (
        r.get("overlay", {})
        .get("musicItemThumbnailOverlayRenderer", {})
        .get("content", {})
        .get("musicPlayButtonRenderer", {})
        .get("playNavigationEndpoint", {})
        .get("watchEndpoint", {})
    )
    if not video_id:
        video_id = overlay_watch.get("videoId")

    # Check watch endpoint inside first column runs
    if not video_id and len(cols) >= 1:
        runs = cols[0].get("musicResponsiveListItemFlexColumnRenderer", {}).get("text", {}).get("runs", [])
        for run in runs:
            ep = run.get("navigationEndpoint", {})
            if "watchEndpoint" in ep:
                video_id = ep["watchEndpoint"].get("videoId")
                break
            if "browseEndpoint" in ep and not browse_id:
                browse_id = ep["browseEndpoint"].get("browseId")

    fixed_cols = r.get("fixedColumns", [])
    duration = None
    for fc in fixed_cols:
        txt = _runs_text(fc.get("musicResponsiveListItemFixedColumnRenderer", {}).get("text"))
        if txt:
            duration = _extract_duration(txt) or txt
            break
    if not duration:
        duration = _extract_duration(subtitle_raw)

    parts = [p.strip() for p in subtitle_raw.split("•") if p.strip()]
    artist = parts[0] if parts else "YouTube Music"
    # Filter type prefixes like "Song • Artist • Album"
    if artist.lower() in ("song", "video", "album", "playlist", "single", "ep") and len(parts) > 1:
        kind_hint = artist.lower()
        artist = parts[1]
        album = parts[2] if len(parts) > 2 and not _extract_duration(parts[2]) else ""
    else:
        kind_hint = "song" if video_id else "collection"
        album = parts[1] if len(parts) > 1 and not _extract_duration(parts[1]) else ""

    thumbs = r.get("thumbnail", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails", [])
    thumb = _pick_thumb(thumbs) or (f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg" if video_id else "")

    if not title or (not video_id and not browse_id):
        return None

    return {
        "kind": "collection" if (browse_id and not video_id) else kind_hint,
        "video_id": video_id,
        "browse_id": browse_id,
        "playlist_id": overlay_watch.get("playlistId") or watch.get("playlistId"),
        "title": title,
        "artist": artist,
        "album": album,
        "duration": duration or "",
        "thumbnail": thumb,
        "subtitle": subtitle_raw,
    }


def _parse_two_row_item(item: dict) -> Optional[Dict[str, Any]]:
    r = item.get("musicTwoRowItemRenderer")
    if not r:
        return None
    title = _runs_text(r.get("title"))
    subtitle = _runs_text(r.get("subtitle"))
    nav = r.get("navigationEndpoint") or {}
    watch = nav.get("watchEndpoint") or {}
    browse = nav.get("browseEndpoint") or {}
    overlay_watch = (
        r.get("thumbnailOverlay", {})
        .get("musicItemThumbnailOverlayRenderer", {})
        .get("content", {})
        .get("musicPlayButtonRenderer", {})
        .get("playNavigationEndpoint", {})
        .get("watchEndpoint", {})
    )
    overlay_playlist = (
        r.get("thumbnailOverlay", {})
        .get("musicItemThumbnailOverlayRenderer", {})
        .get("content", {})
        .get("musicPlayButtonRenderer", {})
        .get("playNavigationEndpoint", {})
        .get("watchPlaylistEndpoint", {})
    )
    video_id = watch.get("videoId") or overlay_watch.get("videoId")
    browse_id = browse.get("browseId")
    playlist_id = (
        watch.get("playlistId")
        or overlay_watch.get("playlistId")
        or overlay_playlist.get("playlistId")
    )
    thumbs = r.get("thumbnailRenderer", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails", [])
    thumb = _pick_thumb(thumbs) or (f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg" if video_id else "")
    if not title or (not video_id and not browse_id and not playlist_id):
        return None

    parts = [p.strip() for p in subtitle.split("•") if p.strip()]
    return {
        "kind": "song" if video_id and not browse_id else "collection",
        "video_id": video_id,
        "browse_id": browse_id,
        "playlist_id": playlist_id,
        "title": title,
        "artist": parts[-1] if parts else "YouTube Music",
        "album": "",
        "duration": "",
        "thumbnail": thumb,
        "subtitle": subtitle,
    }


def get_home(params: Optional[str] = None) -> Dict[str, Any]:
    cache_key = f"home:{params or 'default'}"
    cached = _cached_get(cache_key)
    if cached is not None:
        return cached

    body: Dict[str, Any] = {"context": CONTEXT, "browseId": "FEmusic_home"}
    if params:
        body["params"] = params

    try:
        resp = requests.post(f"{YTM_BASE}/browse?prettyPrint=false", json=body, headers=HEADERS, timeout=8)
        resp.raise_for_status()
        data = resp.json()
        tabs = data.get("contents", {}).get("singleColumnBrowseResultsRenderer", {}).get("tabs", [])
        sl = tabs[0]["tabRenderer"]["content"]["sectionListRenderer"] if tabs else {}

        chips = []
        for c in sl.get("header", {}).get("chipCloudRenderer", {}).get("chips", []):
            cr = c.get("chipCloudChipRenderer", {})
            label = _runs_text(cr.get("text"))
            chip_params = cr.get("navigationEndpoint", {}).get("browseEndpoint", {}).get("params")
            if label and chip_params:
                chips.append({"label": label, "params": chip_params, "selected": bool(cr.get("isSelected"))})

        shelves = []
        for sec in sl.get("contents", []):
            cs = sec.get("musicCarouselShelfRenderer")
            if not cs:
                continue
            header = cs.get("header", {}).get("musicCarouselShelfBasicHeaderRenderer", {})
            title = _runs_text(header.get("title")) or "Recommended"
            items = []
            for raw in cs.get("contents", []):
                parsed = _parse_two_row_item(raw) or _parse_responsive_item(raw)
                if parsed:
                    items.append(parsed)
            if items:
                shelves.append({"title": title, "items": items[:12]})

        result = {"chips": chips, "shelves": shelves, "offline": False}
        return _cached_set(cache_key, result)
    except Exception:
        return {
            "chips": [
                {"label": "Focus", "params": "focus", "selected": params == "focus"},
                {"label": "Relax", "params": "relax", "selected": params == "relax"},
                {"label": "Energize", "params": "energize", "selected": params == "energize"},
            ],
            "shelves": [
                {
                    "title": "Focus Essentials",
                    "items": [
                        {
                            "kind": "song",
                            "video_id": "jfKfPfyJRdk",
                            "browse_id": None,
                            "playlist_id": None,
                            "title": "lofi hip hop radio - beats to relax/study to",
                            "artist": "Lofi Girl",
                            "album": "Lofi Radio",
                            "duration": "LIVE",
                            "thumbnail": "https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg",
                            "subtitle": "Lofi Girl • Study Stream",
                        },
                        {
                            "kind": "song",
                            "video_id": "4xDzrJKXOOY",
                            "browse_id": None,
                            "playlist_id": None,
                            "title": "synthwave radio - chill synth / retro beats",
                            "artist": "Lofi Girl Synthwave",
                            "album": "Retro Study",
                            "duration": "LIVE",
                            "thumbnail": "https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg",
                            "subtitle": "Lofi Girl • Synthwave",
                        },
                    ],
                }
            ],
            "offline": True,
        }


def search_music(query: str, filter_type: Optional[str] = None) -> Dict[str, Any]:
    q = (query or "").strip()
    if not q:
        return {"query": "", "top_result": None, "shelves": []}

    cache_key = f"search:{q}:{filter_type or 'all'}"
    cached = _cached_get(cache_key)
    if cached is not None:
        return cached

    body: Dict[str, Any] = {"context": CONTEXT, "query": q}
    if filter_type and filter_type in FILTER_PARAMS:
        body["params"] = FILTER_PARAMS[filter_type]

    try:
        resp = requests.post(f"{YTM_BASE}/search?prettyPrint=false", json=body, headers=HEADERS, timeout=8)
        resp.raise_for_status()
        data = resp.json()
        tabs = data.get("contents", {}).get("tabbedSearchResultsRenderer", {}).get("tabs", [])
        sections = (
            tabs[0]["tabRenderer"]["content"]["sectionListRenderer"].get("contents", [])
            if tabs
            else []
        )

        top_result = None
        shelves = []

        for sec in sections:
            card = sec.get("musicCardShelfRenderer")
            if card and not top_result:
                vid = (
                    card.get("onTap", {}).get("watchEndpoint", {}).get("videoId")
                    or card.get("buttons", [{}])[0]
                    .get("buttonRenderer", {})
                    .get("command", {})
                    .get("watchEndpoint", {})
                    .get("videoId")
                )
                bid = card.get("onTap", {}).get("browseEndpoint", {}).get("browseId")
                thumbs = card.get("thumbnail", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails", [])
                top_title = _runs_text(card.get("title"))
                top_sub = _runs_text(card.get("subtitle"))
                if top_title and (vid or bid):
                    top_result = {
                        "kind": "collection" if (bid and not vid) else "song",
                        "video_id": vid,
                        "browse_id": bid,
                        "playlist_id": None,
                        "title": top_title,
                        "artist": top_sub.split("•")[-1].strip() if "•" in top_sub else top_sub,
                        "album": "",
                        "duration": _extract_duration(top_sub) or "",
                        "thumbnail": _pick_thumb(thumbs) or (f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid else ""),
                        "subtitle": top_sub,
                    }

            shelf = sec.get("musicShelfRenderer")
            if not shelf:
                continue
            title = _runs_text(shelf.get("title")) or (filter_type.title() if filter_type else "Results")
            items = []
            for raw in shelf.get("contents", []):
                parsed = _parse_responsive_item(raw)
                if parsed:
                    items.append(parsed)
            if items:
                shelves.append({"title": title, "items": items})

        res = {"query": q, "top_result": top_result, "shelves": shelves}
        return _cached_set(cache_key, res)
    except Exception as exc:
        return {"query": q, "top_result": None, "shelves": [], "error": str(exc)}


def get_collection(browse_id: str) -> Dict[str, Any]:
    cache_key = f"col:{browse_id}"
    cached = _cached_get(cache_key)
    if cached is not None:
        return cached

    try:
        resp = requests.post(
            f"{YTM_BASE}/browse?prettyPrint=false",
            json={"context": CONTEXT, "browseId": browse_id},
            headers=HEADERS,
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json()

        title = "Collection"
        subtitle = ""
        thumbnail = ""
        tracks: List[Dict[str, Any]] = []

        # Parse two-column or single-column browse layout
        two_col = data.get("contents", {}).get("twoColumnBrowseResultsRenderer")
        if two_col:
            header_sec = two_col.get("tabs", [{}])[0].get("tabRenderer", {}).get("content", {}).get("sectionListRenderer", {}).get("contents", [])
            for hs in header_sec:
                rh = hs.get("musicResponsiveHeaderRenderer") or hs.get("musicEditablePlaylistDetailHeaderRenderer", {}).get("header", {}).get("musicResponsiveHeaderRenderer")
                if rh:
                    title = _runs_text(rh.get("title")) or title
                    subtitle = _runs_text(rh.get("subtitle")) or _runs_text(rh.get("straplineTextOne"))
                    thumbs = rh.get("thumbnail", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails", [])
                    thumbnail = _pick_thumb(thumbs)
            sec_list = two_col.get("secondaryContents", {}).get("sectionListRenderer", {}).get("contents", [])
        else:
            header = data.get("header", {}).get("musicDetailHeaderRenderer") or {}
            title = _runs_text(header.get("title")) or title
            subtitle = _runs_text(header.get("subtitle"))
            thumbs = header.get("thumbnail", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails", [])
            thumbnail = _pick_thumb(thumbs)
            sec_list = (
                data.get("contents", {})
                .get("singleColumnBrowseResultsRenderer", {})
                .get("tabs", [{}])[0]
                .get("tabRenderer", {})
                .get("content", {})
                .get("sectionListRenderer", {})
                .get("contents", [])
            )

        for sec in sec_list:
            shelf = sec.get("musicShelfRenderer") or sec.get("musicPlaylistShelfRenderer")
            if not shelf:
                continue
            for raw in shelf.get("contents", []):
                parsed = _parse_responsive_item(raw)
                if parsed and parsed.get("video_id"):
                    if not parsed.get("thumbnail") and thumbnail:
                        parsed["thumbnail"] = thumbnail
                    if not parsed.get("album"):
                        parsed["album"] = title
                    tracks.append(parsed)

        res = {
            "browse_id": browse_id,
            "title": title,
            "subtitle": subtitle,
            "thumbnail": thumbnail or (tracks[0]["thumbnail"] if tracks else ""),
            "tracks": tracks,
        }
        return _cached_set(cache_key, res)
    except Exception as exc:
        return {"browse_id": browse_id, "title": "Collection", "subtitle": "", "thumbnail": "", "tracks": [], "error": str(exc)}


def get_radio_queue(video_id: str) -> List[Dict[str, Any]]:
    cache_key = f"radio:{video_id}"
    cached = _cached_get(cache_key)
    if cached is not None:
        return cached

    try:
        resp = requests.post(
            f"{YTM_BASE}/next?prettyPrint=false",
            json={
                "context": CONTEXT,
                "videoId": video_id,
                "playlistId": f"RDAMVM{video_id}",
                "isAudioOnly": True,
            },
            headers=HEADERS,
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json()
        tabs = (
            data.get("contents", {})
            .get("singleColumnMusicWatchNextResultsRenderer", {})
            .get("tabbedRenderer", {})
            .get("watchNextTabbedResultsRenderer", {})
            .get("tabs", [])
        )
        contents = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("musicQueueRenderer", {})
            .get("content", {})
            .get("playlistPanelRenderer", {})
            .get("contents", [])
            if tabs
            else []
        )

        tracks = []
        for item in contents:
            pr = item.get("playlistPanelVideoRenderer")
            if not pr:
                continue
            vid = pr.get("videoId")
            if not vid:
                continue
            title = _runs_text(pr.get("title"))
            artist = _runs_text(pr.get("longBylineText")) or _runs_text(pr.get("shortBylineText"))
            duration = _runs_text(pr.get("lengthText"))
            thumbs = pr.get("thumbnail", {}).get("thumbnails", [])
            tracks.append({
                "kind": "song",
                "video_id": vid,
                "browse_id": None,
                "playlist_id": None,
                "title": title or "Unknown Track",
                "artist": artist.split("•")[0].strip() if artist else "YouTube Music",
                "album": "",
                "duration": duration,
                "thumbnail": _pick_thumb(thumbs) or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                "subtitle": artist,
            })

        return _cached_set(cache_key, tracks)
    except Exception:
        return []


def _parse_lrc(lrc_text: str) -> List[Dict[str, Any]]:
    lines: List[Dict[str, Any]] = []
    for raw in (lrc_text or "").splitlines():
        m = re.match(r"^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$", raw.strip())
        if not m:
            continue
        mins = int(m.group(1))
        secs = int(m.group(2))
        frac = m.group(3) or "0"
        ms_part = int(frac.ljust(3, "0")[:3])
        time_ms = (mins * 60 + secs) * 1000 + ms_part
        text = m.group(4).strip()
        if text:
            lines.append({"time_ms": time_ms, "text": text})
    return lines


def get_lyrics(artist: str, title: str) -> Dict[str, Any]:
    clean_title = re.sub(r"\s*[\(\[].*?[\)\]]", "", title or "").strip() or title
    clean_artist = (artist or "").split(",")[0].split("&")[0].strip()
    cache_key = f"lyrics:{clean_artist}:{clean_title}"
    cached = _cached_get(cache_key)
    if cached is not None:
        return cached

    try:
        resp = requests.get(
            "https://lrclib.net/api/search",
            params={"q": f"{clean_artist} {clean_title}".strip()},
            timeout=6,
        )
        resp.raise_for_status()
        candidates = resp.json() or []
        best = None
        for c in candidates:
            if c.get("syncedLyrics"):
                best = c
                break
        if not best and candidates:
            best = candidates[0]

        if not best:
            return {"synced": [], "plain": "", "source": "lrclib"}

        synced = _parse_lrc(best.get("syncedLyrics") or "")
        plain = best.get("plainLyrics") or ""
        res = {
            "synced": synced,
            "plain": plain,
            "track_name": best.get("trackName"),
            "artist_name": best.get("artistName"),
            "source": "lrclib",
        }
        return _cached_set(cache_key, res)
    except Exception:
        return {"synced": [], "plain": "", "source": "lrclib"}
