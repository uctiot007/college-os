import json
from datetime import date, timedelta
from typing import List, Set

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import AppMeta, Hobby, HobbyCheckin
from schemas import HobbyCreate, HobbyOut, HobbyTask, HobbyUpdate

router = APIRouter(prefix="/api/hobbies", tags=["hobbies"])


def compute_streak(days: Set[str], today: date) -> int:
    """Consecutive days ending today, or ending yesterday if today is not logged yet."""
    cursor = today if today.isoformat() in days else today - timedelta(days=1)
    streak = 0
    while cursor.isoformat() in days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _checkin_days(db: Session, hobby_id: int) -> Set[str]:
    rows = db.query(HobbyCheckin.date).filter(HobbyCheckin.hobby_id == hobby_id).all()
    return {r[0] for r in rows}


def _week_count(days: Set[str], today: date) -> int:
    start = today - timedelta(days=today.weekday())
    return sum(1 for d in days if start.isoformat() <= d <= today.isoformat())


def _serialize_hobby(hobby: Hobby, db: Session) -> HobbyOut:
    try:
        tasks = [HobbyTask(**t) for t in json.loads(hobby.tasks_json or "[]")]
    except Exception:
        tasks = []

    today = date.today()
    days = _checkin_days(db, hobby.id)
    last = max(days) if days else None
    return HobbyOut(
        id=hobby.id,
        name=hobby.name,
        category=hobby.category,
        streak=compute_streak(days, today),
        target_per_week=hobby.target_per_week,
        completed_today=today.isoformat() in days,
        last_logged_date=last,
        status=hobby.status,
        notes=hobby.notes,
        tasks=tasks,
        created_at=hobby.created_at,
        done_this_week=_week_count(days, today),
        recent_days=sorted(d for d in days if d >= (today - timedelta(days=27)).isoformat()),
    )


def migrate_legacy_streaks(db: Session) -> None:
    """Older versions stored a bare counter. Turn it into a check-in log once."""
    if db.query(AppMeta).filter(AppMeta.key == "hobby_checkins_v1").first():
        return
    for hobby in db.query(Hobby).all():
        if hobby.streak <= 0 or db.query(HobbyCheckin).filter(HobbyCheckin.hobby_id == hobby.id).first():
            continue
        try:
            end = date.fromisoformat(hobby.last_logged_date) if hobby.last_logged_date else date.today() - timedelta(days=1)
        except ValueError:
            end = date.today() - timedelta(days=1)
        for i in range(min(hobby.streak, 365)):
            db.add(HobbyCheckin(hobby_id=hobby.id, date=(end - timedelta(days=i)).isoformat()))
    db.add(AppMeta(key="hobby_checkins_v1", value="true"))
    db.commit()


@router.get("", response_model=List[HobbyOut])
def list_hobbies(db: Session = Depends(get_db)):
    hobbies = db.query(Hobby).order_by(Hobby.status.asc(), Hobby.id.asc()).all()
    out = [_serialize_hobby(h, db) for h in hobbies]
    return sorted(out, key=lambda h: (h.status, -h.streak, h.id))


@router.post("", response_model=HobbyOut, status_code=201)
def create_hobby(payload: HobbyCreate, db: Session = Depends(get_db)):
    hobby = Hobby(
        name=payload.name,
        category=payload.category,
        target_per_week=payload.target_per_week,
        status=payload.status,
        notes=payload.notes,
        tasks_json=json.dumps([t.model_dump() for t in payload.tasks]),
    )
    db.add(hobby)
    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby, db)


@router.patch("/{hobby_id}", response_model=HobbyOut)
def update_hobby(hobby_id: int, payload: HobbyUpdate, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")

    data = payload.model_dump(exclude_unset=True)
    # Streak and today's status are derived from the check-in log, never set directly.
    for derived in ("streak", "completed_today", "last_logged_date"):
        data.pop(derived, None)
    if "tasks" in data:
        tasks = data.pop("tasks")
        if tasks is not None:
            hobby.tasks_json = json.dumps([t.model_dump() if hasattr(t, "model_dump") else t for t in tasks])

    for field, val in data.items():
        setattr(hobby, field, val)

    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby, db)


@router.post("/{hobby_id}/checkin", response_model=HobbyOut)
def toggle_hobby_checkin(hobby_id: int, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")

    today_str = date.today().isoformat()
    existing = (
        db.query(HobbyCheckin)
        .filter(HobbyCheckin.hobby_id == hobby_id, HobbyCheckin.date == today_str)
        .first()
    )
    if existing:
        db.delete(existing)
    else:
        db.add(HobbyCheckin(hobby_id=hobby_id, date=today_str))
    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby, db)


@router.delete("/{hobby_id}")
def delete_hobby(hobby_id: int, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")
    db.query(HobbyCheckin).filter(HobbyCheckin.hobby_id == hobby_id).delete()
    db.delete(hobby)
    db.commit()
    return {"deleted": True, "id": hobby_id}
