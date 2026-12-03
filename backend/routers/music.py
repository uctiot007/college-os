from collections import Counter
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import get_db
from models import MusicHistory, MusicLike, MusicPlaylist, MusicPlaylistTrack
from services.yt_auth import (
    fetch_yt_account_library,
    fetch_yt_playlist_collection,
    get_yt_auth_status,
    logout_yt,
    start_yt_oauth_login,
)
from services.ytmusic import (
    get_collection,
    get_home,
    get_lyrics,
    get_radio_queue,
    search_music,
)

router = APIRouter(prefix="/api/music", tags=["music"])


class TrackPayload(BaseModel):
    video_id: str = Field(..., min_length=1)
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


@router.get("/auth/status")
def music_auth_status():
    return get_yt_auth_status()


@router.post("/auth/login")
def music_auth_login():
    return start_yt_oauth_login()


@router.post("/auth/logout")
def music_auth_logout():
    return logout_yt()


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
def music_collection(browse_id: str):
    if browse_id.startswith("VL"):
        authed = fetch_yt_playlist_collection(browse_id[2:])
        if authed is not None:
            return authed
    return get_collection(browse_id)


@router.get("/radio/{video_id}")
def music_radio(video_id: str):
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
    yt_auth = get_yt_auth_status()
    yt_account = (
        fetch_yt_account_library(force_refresh=refresh, cached_only=cached_only)
        if yt_auth.get("connected")
        else {"yt_playlists": [], "yt_likes": []}
    )
    # Re-read auth status so any API error/channel_title discovered during fetch is included
    yt_auth = get_yt_auth_status()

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
