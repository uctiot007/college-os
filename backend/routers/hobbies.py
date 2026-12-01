import json
from datetime import date
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Hobby
from schemas import HobbyCreate, HobbyOut, HobbyTask, HobbyUpdate

router = APIRouter(prefix="/api/hobbies", tags=["hobbies"])


def _serialize_hobby(hobby: Hobby) -> HobbyOut:
    try:
        raw_tasks = json.loads(hobby.tasks_json or "[]")
        tasks = [HobbyTask(**t) for t in raw_tasks]
    except Exception:
        tasks = []

    return HobbyOut(
        id=hobby.id,
        name=hobby.name,
        category=hobby.category,
        streak=hobby.streak,
        target_per_week=hobby.target_per_week,
        completed_today=hobby.completed_today,
        last_logged_date=hobby.last_logged_date,
        status=hobby.status,
        notes=hobby.notes,
        tasks=tasks,
        created_at=hobby.created_at,
    )


@router.get("", response_model=List[HobbyOut])
def list_hobbies(db: Session = Depends(get_db)):
    hobbies = db.query(Hobby).order_by(Hobby.status.asc(), Hobby.streak.desc(), Hobby.id.asc()).all()
    return [_serialize_hobby(h) for h in hobbies]


@router.post("", response_model=HobbyOut, status_code=201)
def create_hobby(payload: HobbyCreate, db: Session = Depends(get_db)):
    hobby = Hobby(
        name=payload.name,
        category=payload.category,
        streak=payload.streak,
        target_per_week=payload.target_per_week,
        completed_today=payload.completed_today,
        last_logged_date=payload.last_logged_date,
        status=payload.status,
        notes=payload.notes,
        tasks_json=json.dumps([t.model_dump() for t in payload.tasks]),
    )
    db.add(hobby)
    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby)


@router.patch("/{hobby_id}", response_model=HobbyOut)
def update_hobby(hobby_id: int, payload: HobbyUpdate, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")

    data = payload.model_dump(exclude_unset=True)
    if "tasks" in data and data["tasks"] is not None:
        hobby.tasks_json = json.dumps([t.model_dump() if hasattr(t, "model_dump") else t for t in data.pop("tasks")])

    for field, val in data.items():
        setattr(hobby, field, val)

    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby)


@router.post("/{hobby_id}/checkin", response_model=HobbyOut)
def toggle_hobby_checkin(hobby_id: int, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")

    today_str = date.today().isoformat()
    if hobby.completed_today and hobby.last_logged_date == today_str:
        hobby.completed_today = False
        hobby.streak = max(0, hobby.streak - 1)
    else:
        hobby.completed_today = True
        hobby.last_logged_date = today_str
        hobby.streak = hobby.streak + 1

    db.commit()
    db.refresh(hobby)
    return _serialize_hobby(hobby)


@router.delete("/{hobby_id}")
def delete_hobby(hobby_id: int, db: Session = Depends(get_db)):
    hobby = db.query(Hobby).filter(Hobby.id == hobby_id).first()
    if not hobby:
        raise HTTPException(status_code=404, detail="Hobby not found")
    db.delete(hobby)
    db.commit()
    return {"deleted": True, "id": hobby_id}
