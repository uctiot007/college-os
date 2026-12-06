from concurrent.futures import ThreadPoolExecutor
from datetime import date
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models import CourseNote, Event, Hobby, Reminder
from routers.hobbies import _serialize_hobby
from schemas import CourseNoteOut, ReminderOut
from services.recurrence import expand_events, roll_reminders
from services.google_auth import get_auth_status
from services.google_sync import (
    expire_google_cache,
    get_assignments,
    get_college_emails,
    get_courses,
)

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard")
def get_dashboard(
    refresh: bool = Query(False),
    local_only: bool = Query(False, description="Reuse cached Google data even if stale; for quick reloads after local edits"),
    db: Session = Depends(get_db),
):
    today_str = date.today().isoformat()
    stale_ok = local_only and not refresh
    # A quick load answers from what is saved locally; a full load talks to Google, with
    # Gmail and Classroom fetched side by side.
    auth = get_auth_status(fast=stale_ok)
    with ThreadPoolExecutor(max_workers=2) as pool:
        emails_future = pool.submit(get_college_emails, force_refresh=refresh, allow_stale=stale_ok)
        courses_res = get_courses(force_refresh=refresh, allow_stale=stale_ok)
        assignments_res = get_assignments(force_refresh=refresh, allow_stale=stale_ok, courses_res=courses_res)
        emails_res = emails_future.result()

    # Read local data after the (possibly slow) Google calls so the response reflects
    # any edit or delete made while the sync was running.
    roll_reminders(db, date.today())
    events = db.query(Event).order_by(Event.date.asc(), Event.time.asc()).all()
    reminders = (
        db.query(Reminder)
        .order_by(Reminder.completed.asc(), Reminder.date.asc(), Reminder.time.asc())
        .all()
    )
    hobbies = db.query(Hobby).order_by(Hobby.status.asc(), Hobby.id.asc()).all()
    course_notes = db.query(CourseNote).all()

    today_reminders = [
        ReminderOut.model_validate(r).model_dump()
        for r in reminders
        if r.date == today_str
    ]

    assignments = assignments_res.get("assignments", [])
    courses = courses_res.get("courses", [])
    emails = emails_res.get("emails", [])
    pending_assignments = [a for a in assignments if not a.get("is_submitted")]

    return {
        "today": today_str,
        "auth": auth,
        "events": expand_events(events, date.today()),
        "reminders": [ReminderOut.model_validate(r).model_dump() for r in reminders],
        "today_reminders": today_reminders,
        "hobbies": [_serialize_hobby(h, db).model_dump() for h in hobbies],
        "courses": courses,
        "course_notes": [CourseNoteOut.model_validate(n).model_dump() for n in course_notes],
        "assignments": assignments,
        "earliest_assignment": assignments_res.get("earliest_upcoming"),
        "emails": emails,
        "counts": {
            "courses": len(courses),
            "pending_assignments": len(pending_assignments),
            "hobbies": len([h for h in hobbies if h.status == "active"]),
            "active_reminders": len([r for r in reminders if not r.completed]),
            "college_emails": len(emails),
        },
        "errors": {
            "courses": courses_res.get("error"),
            "assignments": assignments_res.get("error"),
            "emails": emails_res.get("error"),
        },
        "error_links": {
            "courses": courses_res.get("enable_url"),
            "assignments": assignments_res.get("enable_url"),
            "emails": emails_res.get("enable_url"),
        },
    }


@router.post("/sync/refresh")
def refresh_sync():
    expire_google_cache()
    return {"status": "cache_cleared"}
