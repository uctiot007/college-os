from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models import Event, Reminder
from schemas import EventOut, ReminderCreate, ReminderOut, ReminderUpdate

router = APIRouter(prefix="/api/reminders", tags=["reminders"])


@router.get("", response_model=List[ReminderOut])
def list_reminders(
    date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(Reminder)
    if date:
        query = query.filter(Reminder.date == date)
    return query.order_by(Reminder.completed.asc(), Reminder.date.asc(), Reminder.time.asc()).all()


@router.post("", response_model=ReminderOut, status_code=201)
def create_reminder(payload: ReminderCreate, db: Session = Depends(get_db)):
    reminder = Reminder(**payload.model_dump())
    db.add(reminder)
    db.commit()
    db.refresh(reminder)
    return reminder


@router.patch("/{reminder_id}", response_model=ReminderOut)
def update_reminder(reminder_id: int, payload: ReminderUpdate, db: Session = Depends(get_db)):
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(reminder, field, val)

    db.commit()
    db.refresh(reminder)
    return reminder


@router.post("/{reminder_id}/to-event", response_model=EventOut, status_code=201)
def convert_reminder_to_event(reminder_id: int, db: Session = Depends(get_db)):
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    event = Event(
        title=reminder.title,
        date=reminder.date,
        time=reminder.time,
        category="deadline" if reminder.priority == "urgent" else "personal",
        description=reminder.notes or f"Converted from {reminder.source} reminder",
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.delete("/{reminder_id}")
def delete_reminder(reminder_id: int, db: Session = Depends(get_db)):
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")
    db.delete(reminder)
    db.commit()
    return {"deleted": True, "id": reminder_id}
