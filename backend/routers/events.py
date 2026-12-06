from calendar import monthrange
from datetime import date as Date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models import Event
from schemas import EventCreate, EventOut, EventUpdate
from services.recurrence import expand_events

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("", response_model=List[EventOut])
def list_events(
    date: Optional[str] = Query(None),
    month: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    today = Date.today()
    start = end = None
    try:
        if date:
            start = end = Date.fromisoformat(date)
        elif month:
            y, m = (int(x) for x in month.split("-")[:2])
            start, end = Date(y, m, 1), Date(y, m, monthrange(y, m)[1])
    except ValueError:
        raise HTTPException(status_code=422, detail="Bad date or month")
    events = db.query(Event).order_by(Event.date.asc(), Event.time.asc()).all()
    # Weekly (timetable) events show up on every week in the range.
    return expand_events(events, today, start, end)


@router.post("", response_model=EventOut, status_code=201)
def create_event(payload: EventCreate, db: Session = Depends(get_db)):
    event = Event(**payload.model_dump())
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.patch("/{event_id}", response_model=EventOut)
def update_event(event_id: int, payload: EventUpdate, db: Session = Depends(get_db)):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(event, field, val)

    db.commit()
    db.refresh(event)
    return event


@router.delete("/{event_id}")
def delete_event(event_id: int, db: Session = Depends(get_db)):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    db.delete(event)
    db.commit()
    return {"deleted": True, "id": event_id}
