"""Settings the backend needs to know about. UI preferences live in the app itself."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import UserSetting
from schemas import BackendSettings
from services.google_sync import DEFAULT_GMAIL_QUERY, set_gmail_preferences

router = APIRouter(prefix="/api/settings", tags=["settings"])

_KEYS = ("gmail_query", "college_domain")


def load_backend_settings(db: Session) -> BackendSettings:
    rows = {r.key: r.value for r in db.query(UserSetting).filter(UserSetting.key.in_(_KEYS)).all()}
    return BackendSettings(
        gmail_query=rows.get("gmail_query", ""),
        college_domain=rows.get("college_domain", ""),
    )


def apply_backend_settings(db: Session) -> None:
    s = load_backend_settings(db)
    set_gmail_preferences(s.gmail_query, s.college_domain)


@router.get("")
def get_settings(db: Session = Depends(get_db)):
    s = load_backend_settings(db)
    return {**s.model_dump(), "default_gmail_query": DEFAULT_GMAIL_QUERY}


@router.put("")
def put_settings(payload: BackendSettings, db: Session = Depends(get_db)):
    for key in _KEYS:
        value = getattr(payload, key).strip()
        row = db.query(UserSetting).filter(UserSetting.key == key).first()
        if row:
            row.value = value
        else:
            db.add(UserSetting(key=key, value=value))
    db.commit()
    apply_backend_settings(db)
    return {**load_backend_settings(db).model_dump(), "default_gmail_query": DEFAULT_GMAIL_QUERY}
