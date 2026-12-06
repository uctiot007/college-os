from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import Boolean, DateTime, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)  # YYYY-MM-DD
    time: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)  # HH:MM
    end_time: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    category: Mapped[str] = mapped_column(String(40), default="lecture")  # lecture|exam|deadline|personal
    location: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Timetable: repeats every week on the same weekday, from `date` until `repeat_until`.
    repeat_weekly: Mapped[bool] = mapped_column(Boolean, default=False)
    repeat_until: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Reminder(Base):
    __tablename__ = "reminders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)  # YYYY-MM-DD
    time: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    priority: Mapped[str] = mapped_column(String(20), default="normal")  # normal|urgent
    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(30), default="manual")  # manual|gmail
    source_ref: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Comes back every week: ticking it off moves it to the same day and time next week.
    repeat_weekly: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Hobby(Base):
    __tablename__ = "hobbies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(60), default="Creative")
    streak: Mapped[int] = mapped_column(Integer, default=0)
    target_per_week: Mapped[int] = mapped_column(Integer, default=3)
    completed_today: Mapped[bool] = mapped_column(Boolean, default=False)
    last_logged_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="active")  # active|backlog|completed
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tasks_json: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class HobbyCheckin(Base):
    """One row per hobby per day it was done. Streaks are derived from this log."""

    __tablename__ = "hobby_checkins"
    __table_args__ = (UniqueConstraint("hobby_id", "date", name="uq_hobby_checkin_day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    hobby_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    date: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD local
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CourseNote(Base):
    __tablename__ = "course_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    course_id: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    course_name: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AppMeta(Base):
    __tablename__ = "app_meta"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(String(255), nullable=False)


class UserSetting(Base):
    """Backend-side personal settings (things the server needs, e.g. the Gmail filter)."""

    __tablename__ = "user_settings"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False, default="")


class MusicPlaylist(Base):
    __tablename__ = "music_playlists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    cover_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MusicPlaylistTrack(Base):
    __tablename__ = "music_playlist_tracks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    playlist_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    video_id: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    artist: Mapped[str] = mapped_column(String(200), default="Unknown Artist")
    album: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    duration: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    thumbnail: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MusicLike(Base):
    __tablename__ = "music_likes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    video_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    artist: Mapped[str] = mapped_column(String(200), default="Unknown Artist")
    album: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    duration: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    thumbnail: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    liked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MusicHistory(Base):
    __tablename__ = "music_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    video_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    artist: Mapped[str] = mapped_column(String(200), default="Unknown Artist")
    album: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    duration: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    thumbnail: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    played_seconds: Mapped[int] = mapped_column(Integer, default=0)
    played_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
