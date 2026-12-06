"""Weekly repeats for the timetable.

A weekly event is stored once and shown on its weekday every week, from its first date until
`repeat_until` (if set). A weekly reminder is stored once too, but only its next time is shown:
ticking it off, or letting the day pass, moves it to the same weekday and time the week after.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Iterable, List, Optional

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from models import Event, Reminder
from schemas import EventOut

WEEKS_BACK = 8
WEEKS_AHEAD = 26


def _d(s: Optional[str]) -> Optional[date]:
    try:
        return date.fromisoformat(s) if s else None
    except ValueError:
        return None


def expand_events(
    events: Iterable[Event],
    today: date,
    start: Optional[date] = None,
    end: Optional[date] = None,
) -> List[dict]:
    """Every event as it appears on the calendar between start and end (default: 8 weeks back
    to 26 weeks ahead). Weekly events appear once per week, keeping their id."""
    start = start or today - timedelta(weeks=WEEKS_BACK)
    end = end or today + timedelta(weeks=WEEKS_AHEAD)
    out: List[dict] = []
    for ev in events:
        base = EventOut.model_validate(ev).model_dump()
        first = _d(ev.date)
        if not ev.repeat_weekly or first is None:
            out.append(base)
            continue
        last = min(end, _d(ev.repeat_until) or end)
        day = first
        if day < start:
            day = first + timedelta(weeks=(start - first).days // 7)
            if day < start:
                day += timedelta(weeks=1)
        while day <= last:
            out.append({**base, "date": day.isoformat(), "series_date": ev.date})
            day += timedelta(weeks=1)
    out.sort(key=lambda e: (e["date"], e.get("time") or ""))
    return out


def next_weekly_date(current: str, today: date, after_today: bool = False, skip_current: bool = False) -> str:
    d = _d(current) or today
    if skip_current:
        d += timedelta(weeks=1)
    while d < today or (after_today and d <= today):
        d += timedelta(weeks=1)
    return d.isoformat()


def roll_reminders(db: Session, today: date) -> None:
    """Weekly reminders whose day has passed move to their next week."""
    stale = (
        db.query(Reminder)
        .filter(Reminder.repeat_weekly.is_(True), Reminder.date < today.isoformat())
        .all()
    )
    for r in stale:
        r.date = next_weekly_date(r.date, today)
        r.completed = False
    if stale:
        db.commit()


def ensure_columns(engine) -> None:
    """Add the repeat columns to databases made before the timetable existed."""
    wanted = {
        "events": {"repeat_weekly": "BOOLEAN DEFAULT 0", "repeat_until": "VARCHAR(10)"},
        "reminders": {"repeat_weekly": "BOOLEAN DEFAULT 0"},
    }
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in wanted.items():
            if not insp.has_table(table):
                continue
            have = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in have:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
