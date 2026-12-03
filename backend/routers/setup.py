"""First-run setup: each install brings its own Google OAuth client (no shared server)."""
from fastapi import APIRouter, HTTPException

from schemas import OAuthClientPayload
from services import google_auth, ytm_session
from services.google_sync import clear_google_cache
from services.oauth_client import (
    clear_client_config,
    client_source,
    get_project_id,
    masked_client_id,
    save_client_config,
)

router = APIRouter(prefix="/api/setup", tags=["setup"])


def _status() -> dict:
    google = google_auth.get_auth_status()
    yt = ytm_session.status()
    return {
        "client_configured": client_source() is not None,
        "client_source": client_source(),
        "client_id_hint": masked_client_id(),
        "project_id": get_project_id(),
        "google_connected": google["connected"],
        "google_email": google["email"],
        "google_last_error": google.get("last_error"),
        "youtube_connected": yt["signed_in"],
        "youtube_channel": yt["account_name"],
    }


@router.get("/status")
def setup_status():
    return _status()


@router.post("/client")
def import_client(payload: OAuthClientPayload):
    ok, err, _ = save_client_config(payload.client_json)
    if not ok:
        raise HTTPException(status_code=422, detail=err)
    # A new client invalidates tokens minted by the old one. YouTube Music has its own
    # sign-in that does not depend on the Google app, so it stays.
    google_auth.logout()
    clear_google_cache()
    return _status()


@router.delete("/client")
def remove_client():
    google_auth.logout()
    clear_client_config()
    clear_google_cache()
    return _status()
