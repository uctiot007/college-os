from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models import CourseNote
from schemas import CourseNoteOut, CourseNoteUpsert
from services.google_sync import get_assignments, get_courses

router = APIRouter(prefix="/api/classroom", tags=["classroom"])


@router.get("/courses")
def list_courses(refresh: bool = Query(False)):
    return get_courses(force_refresh=refresh)


@router.get("/assignments")
def list_assignments(refresh: bool = Query(False)):
    return get_assignments(force_refresh=refresh)


@router.get("/notes", response_model=list[CourseNoteOut])
def list_course_notes(db: Session = Depends(get_db)):
    return db.query(CourseNote).order_by(CourseNote.updated_at.desc()).all()


@router.put("/notes/{course_id}", response_model=CourseNoteOut)
def upsert_course_note(
    course_id: str,
    payload: CourseNoteUpsert,
    db: Session = Depends(get_db),
):
    existing = db.query(CourseNote).filter(CourseNote.course_id == course_id).first()
    if existing:
        existing.course_name = payload.course_name
        existing.content = payload.content
        db.commit()
        db.refresh(existing)
        return existing

    note = CourseNote(
        course_id=course_id,
        course_name=payload.course_name,
        content=payload.content,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note
