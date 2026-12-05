from collections import Counter
from typing import List, Optional
import time

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import get_db
from models import MusicHistory, MusicLike, MusicPlaylist, MusicPlaylistTrack
from security import STREAM_TICKET_SECONDS, make_stream_ticket
from services import ytm_session, ytstream
from services.ytmusic import (
    get_collection,
    get_home,
    get_lyrics,
    get_radio_queue,
    search_music,
)

router = APIRouter(prefix="/api/music", tags=["music"])


class TrackPayload(BaseModel):
    video_id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{11}$")
    title: str = Field(..., min_length=1)
    artist: str = "YouTube Music"
    album: Optional[str] = ""
    duration: Optional[str] = ""
    thumbnail: Optional[str] = ""


class PlaylistCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = ""
    cover_url: Optional[str] = ""
    pinned: bool = False


class PlaylistUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=160)
    description: Optional[str] = None
    pinned: Optional[bool] = None


class HistoryLogPayload(TrackPayload):
    played_seconds: int = 30


class CookiePayload(BaseModel):
    cookie: str = Field(..., min_length=10, max_length=20000)


def music_auth() -> dict:
    """YouTube Music sign-in state, kept in the shape the UI already uses."""
    st = ytm_session.status()
    return {
        "connected": st["signed_in"],
        "channel_title": st["account_name"],
        "account_handle": st["account_handle"],
        "account_photo": st["account_photo"],
        "credentials_configured": True,
        "project_id": None,
        "auth_in_progress": False,
        "last_error": st["last_error"],
        "enable_api_url": None,
    }


@router.get("/auth/status")
def music_auth_status():
    return music_auth()


@router.post("/auth/cookie")
def music_auth_cookie(payload: CookiePayload):
    res = ytm_session.sign_in(payload.cookie)
    if not res.get("ok"):
        raise HTTPException(status_code=422, detail=res.get("message") or "Sign-in failed")
    return music_auth()


@router.post("/auth/logout")
def music_auth_logout():
    ytm_session.sign_out()
    return music_auth()


@router.get("/home")
def music_home(params: Optional[str] = Query(None)):
    return get_home(params=params)


@router.get("/search")
def music_search(
    q: str = Query(""),
    filter: Optional[str] = Query(None),
):
    return search_music(query=q, filter_type=filter)


@router.get("/collection/{browse_id}")
def music_collection(browse_id: str = Path(..., pattern=r"^[A-Za-z0-9_-]{2,80}$")):
    if browse_id.startswith("VL") and ytm_session.is_signed_in():
        authed = ytm_session.collection(browse_id)
        if authed is not None:
            return authed
    return get_collection(browse_id)


@router.get("/radio/{video_id}")
def music_radio(video_id: str = Path(..., pattern=r"^[A-Za-z0-9_-]{11}$")):
    return {"video_id": video_id, "tracks": get_radio_queue(video_id)}


@router.get("/lyrics")
def music_lyrics(artist: str = Query(""), title: str = Query("")):
    return get_lyrics(artist=artist, title=title)


@router.get("/library")
def music_library(
    refresh: bool = Query(False),
    cached_only: bool = Query(False, description="Never call the YouTube API; use whatever is cached"),
    db: Session = Depends(get_db),
):
    playlists = (
        db.query(MusicPlaylist)
        .order_by(MusicPlaylist.pinned.desc(), MusicPlaylist.created_at.desc())
        .all()
    )
    playlist_out = []
    for p in playlists:
        tracks = (
            db.query(MusicPlaylistTrack)
            .filter(MusicPlaylistTrack.playlist_id == p.id)
            .order_by(MusicPlaylistTrack.position.asc(), MusicPlaylistTrack.id.asc())
            .all()
        )
        playlist_out.append({
            "id": p.id,
            "name": p.name,
            "description": p.description or "",
            "cover_url": p.cover_url or (tracks[0].thumbnail if tracks else ""),
            "pinned": p.pinned,
            "tracks": [
                {
                    "id": t.id,
                    "video_id": t.video_id,
                    "title": t.title,
                    "artist": t.artist,
                    "album": t.album or "",
                    "duration": t.duration or "",
                    "thumbnail": t.thumbnail or "",
                }
                for t in tracks
            ],
        })

    likes = db.query(MusicLike).order_by(MusicLike.liked_at.desc()).all()
    history = (
        db.query(MusicHistory)
        .order_by(MusicHistory.played_at.desc())
        .limit(100)
        .all()
    )

    artist_counts = Counter(h.artist for h in history if h.artist)
    total_seconds = sum(h.played_seconds for h in history)
    yt_account = ytm_session.fetch_library(force_refresh=refresh, cached_only=cached_only)
    # Read auth after the fetch so an expired session shows up straight away.
    yt_auth = music_auth()

    return {
        "yt_auth": yt_auth,
        "yt_playlists": yt_account["yt_playlists"],
        "yt_likes": yt_account["yt_likes"],
        "playlists": playlist_out,
        "likes": [
            {
                "id": l.id,
                "video_id": l.video_id,
                "title": l.title,
                "artist": l.artist,
                "album": l.album or "",
                "duration": l.duration or "",
                "thumbnail": l.thumbnail or "",
                "liked_at": l.liked_at.isoformat(),
            }
            for l in likes
        ],
        "history": [
            {
                "id": h.id,
                "video_id": h.video_id,
                "title": h.title,
                "artist": h.artist,
                "album": h.album or "",
                "duration": h.duration or "",
                "thumbnail": h.thumbnail or "",
                "played_seconds": h.played_seconds,
                "played_at": h.played_at.isoformat(),
            }
            for h in history
        ],
        "stats": {
            "total_plays": len(history),
            "total_minutes": round(total_seconds / 60),
            "liked_count": len(likes),
            "top_artists": [
                {"artist": name, "plays": count}
                for name, count in artist_counts.most_common(6)
            ],
        },
    }


@router.post("/playlists", status_code=201)
def create_playlist(payload: PlaylistCreate, db: Session = Depends(get_db)):
    p = MusicPlaylist(
        name=payload.name,
        description=payload.description,
        cover_url=payload.cover_url,
        pinned=payload.pinned,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description or "",
        "cover_url": p.cover_url or "",
        "pinned": p.pinned,
        "tracks": [],
    }


@router.patch("/playlists/{playlist_id}")
def update_playlist(playlist_id: int, payload: PlaylistUpdate, db: Session = Depends(get_db)):
    p = db.query(MusicPlaylist).filter(MusicPlaylist.id == playlist_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Playlist not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(p, k, v)
    db.commit()
    return {"id": p.id, "name": p.name, "pinned": p.pinned}


@router.delete("/playlists/{playlist_id}")
def delete_playlist(playlist_id: int, db: Session = Depends(get_db)):
    p = db.query(MusicPlaylist).filter(MusicPlaylist.id == playlist_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Playlist not found")
    db.query(MusicPlaylistTrack).filter(MusicPlaylistTrack.playlist_id == playlist_id).delete()
    db.delete(p)
    db.commit()
    return {"deleted": True}


@router.post("/playlists/{playlist_id}/tracks", status_code=201)
def add_track_to_playlist(playlist_id: int, payload: TrackPayload, db: Session = Depends(get_db)):
    p = db.query(MusicPlaylist).filter(MusicPlaylist.id == playlist_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Playlist not found")
    count = (
        db.query(MusicPlaylistTrack)
        .filter(MusicPlaylistTrack.playlist_id == playlist_id)
        .count()
    )
    t = MusicPlaylistTrack(
        playlist_id=playlist_id,
        video_id=payload.video_id,
        title=payload.title,
        artist=payload.artist,
        album=payload.album,
        duration=payload.duration,
        thumbnail=payload.thumbnail,
        position=count,
    )
    if not p.cover_url and payload.thumbnail:
        p.cover_url = payload.thumbnail
    db.add(t)
    db.commit()
    db.refresh(t)
    return {"id": t.id, "video_id": t.video_id, "title": t.title}


@router.delete("/playlists/{playlist_id}/tracks/{track_id}")
def remove_track_from_playlist(playlist_id: int, track_id: int, db: Session = Depends(get_db)):
    t = (
        db.query(MusicPlaylistTrack)
        .filter(
            MusicPlaylistTrack.playlist_id == playlist_id,
            MusicPlaylistTrack.id == track_id,
        )
        .first()
    )
    if not t:
        raise HTTPException(status_code=404, detail="Track not found")
    db.delete(t)
    db.commit()
    return {"deleted": True}


@router.post("/likes/toggle")
def toggle_like(payload: TrackPayload, db: Session = Depends(get_db)):
    existing = db.query(MusicLike).filter(MusicLike.video_id == payload.video_id).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"liked": False, "video_id": payload.video_id}

    like = MusicLike(
        video_id=payload.video_id,
        title=payload.title,
        artist=payload.artist,
        album=payload.album,
        duration=payload.duration,
        thumbnail=payload.thumbnail,
    )
    db.add(like)
    db.commit()
    return {"liked": True, "video_id": payload.video_id}


@router.post("/history")
def log_history(payload: HistoryLogPayload, db: Session = Depends(get_db)):
    entry = MusicHistory(
        video_id=payload.video_id,
        title=payload.title,
        artist=payload.artist,
        album=payload.album,
        duration=payload.duration,
        thumbnail=payload.thumbnail,
        played_seconds=payload.played_seconds,
    )
    db.add(entry)
    db.commit()
    return {"logged": True, "id": entry.id}


# ---- Direct audio for songs the embedded player refuses (uploader blocked embedding) ----

VIDEO_ID = Path(..., pattern=r"^[A-Za-z0-9_-]{11}$")


@router.post("/stream/{video_id}/prepare")
def prepare_stream(video_id: str = VIDEO_ID, alt: bool = Query(False)):
    """Finds the song's audio and hands back a signed local URL for <audio>.
    alt=true is the backup for when the player couldn't open the streamed format: the whole
    song is downloaded (any format) and played from a local file."""
    expires = int(time.time()) + STREAM_TICKET_SECONDS
    ticket = make_stream_ticket(video_id, expires)
    try:
        if alt:
            path = ytstream.download(video_id)
            return {
                "url": f"/api/music/stream/{video_id}?e={expires}&t={ticket}&alt=1",
                "mime": ytstream.mime_for(path),
                "duration": 0,
            }
        entry = ytstream.resolve(video_id)
    except ytstream.StreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    return {
        "url": f"/api/music/stream/{video_id}?e={expires}&t={ticket}",
        "mime": entry["mime"],
        "duration": entry["duration"],
    }


class PrefetchPayload(BaseModel):
    video_ids: List[str] = Field(default_factory=list, max_length=5)


@router.post("/stream/prefetch")
def prefetch_streams(payload: PrefetchPayload):
    import re

    ids = [v for v in payload.video_ids if re.fullmatch(r"[A-Za-z0-9_-]{11}", v)]
    ytstream.prefetch(ids)
    return {"queued": len(ids)}


@router.get("/stream/{video_id}")
def stream_audio(request: Request, video_id: str = VIDEO_ID, alt: bool = Query(False)):
    if alt:
        # The downloaded song, served from disk with full seeking (Range) support.
        path = ytstream._downloaded(video_id)
        if not path:
            raise HTTPException(status_code=404, detail="This song isn't downloaded.")
        return FileResponse(path, media_type=ytstream.mime_for(path), headers={"Cache-Control": "no-store"})
    try:
        upstream, entry = ytstream.open_stream(video_id, request.headers.get("range"))
    except ytstream.StreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "no-store"}
    for key in ("Content-Length", "Content-Range"):
        if upstream.headers.get(key):
            headers[key] = upstream.headers[key]
    return StreamingResponse(
        ytstream.iter_body(upstream),
        status_code=upstream.status_code,
        media_type=upstream.headers.get("Content-Type") or entry["mime"],
        headers=headers,
    )
