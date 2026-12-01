from fastapi import APIRouter, Query
from services.google_sync import get_college_emails

router = APIRouter(prefix="/api/gmail", tags=["gmail"])


@router.get("/college")
def list_college_emails(refresh: bool = Query(False)):
    return get_college_emails(force_refresh=refresh)
