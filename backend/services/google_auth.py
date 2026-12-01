import json
import threading
from pathlib import Path
from typing import Optional

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build

BASE_DIR = Path(__file__).resolve().parent.parent
CREDENTIALS_PATH = BASE_DIR.parent / "api" / "classroom_api.json"
TOKEN_PATH = BASE_DIR / "token.json"

SCOPES = [
    "https://www.googleapis.com/auth/classroom.courses.readonly",
    "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
    "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly",
    "https://www.googleapis.com/auth/gmail.readonly",
]

_auth_lock = threading.Lock()
_auth_in_progress = False
_last_auth_error: Optional[str] = None
_cached_email: Optional[str] = None


def credentials_configured() -> bool:
    return CREDENTIALS_PATH.exists()


def get_credentials() -> Optional[Credentials]:
    """Load credentials from token.json and refresh if expired."""
    global _cached_email
    if not TOKEN_PATH.exists():
        return None

    try:
        creds = Credentials.from_authorized_user_file(str(TOKEN_PATH))
    except Exception:
        return None

    if not creds or not set(SCOPES).issubset(creds.scopes or []):
        return None

    if creds and creds.valid:
        return creds

    if creds and creds.expired and creds.refresh_token:
        try:
            creds.refresh(Request())
            TOKEN_PATH.write_text(creds.to_json(), encoding="utf-8")
            return creds
        except Exception:
            return None

    return None


def get_connected_email(creds: Optional[Credentials]) -> Optional[str]:
    """Fetch the signed-in Google account email via Gmail profile API."""
    global _cached_email
    if not creds or not creds.valid:
        _cached_email = None
        return None
    if _cached_email:
        return _cached_email
    try:
        gmail = build("gmail", "v1", credentials=creds, cache_discovery=False)
        profile = gmail.users().getProfile(userId="me").execute()
        _cached_email = profile.get("emailAddress")
        return _cached_email
    except Exception:
        return None


def get_auth_status() -> dict:
    creds = get_credentials()
    connected = bool(creds and creds.valid)
    email = get_connected_email(creds) if connected else None
    scopes = list(creds.scopes) if (creds and creds.scopes) else (SCOPES if connected else [])
    return {
        "connected": connected,
        "email": email,
        "scopes": scopes,
        "credentials_configured": credentials_configured(),
        "auth_in_progress": _auth_in_progress,
        "last_error": _last_auth_error,
    }


def _run_flow_worker() -> None:
    global _auth_in_progress, _last_auth_error, _cached_email
    try:
        flow = InstalledAppFlow.from_client_secrets_file(str(CREDENTIALS_PATH), SCOPES)
        creds = flow.run_local_server(
            port=0,
            open_browser=True,
            timeout_seconds=180,
            access_type="offline",
            prompt="consent",
            success_message=(
                "college-os connected successfully! You may close this browser tab and return to the app."
            ),
        )
        TOKEN_PATH.write_text(creds.to_json(), encoding="utf-8")
        _cached_email = None
        get_connected_email(creds)
        _last_auth_error = None
    except Exception as exc:
        _last_auth_error = str(exc)
    finally:
        with _auth_lock:
            _auth_in_progress = False


def start_oauth_login() -> dict:
    """Trigger Desktop InstalledAppFlow OAuth consent in a background thread."""
    global _auth_in_progress, _last_auth_error

    if not credentials_configured():
        _last_auth_error = f"Missing OAuth client file at {CREDENTIALS_PATH}"
        return {
            "status": "error",
            "connected": False,
            "message": _last_auth_error,
        }

    existing = get_credentials()
    if existing and existing.valid:
        return {
            "status": "connected",
            "connected": True,
            "message": "Google account is already connected.",
        }

    with _auth_lock:
        if _auth_in_progress:
            return {
                "status": "pending",
                "connected": False,
                "message": "Google sign-in is already in progress. Complete consent in your browser.",
            }
        _auth_in_progress = True
        _last_auth_error = None

    worker = threading.Thread(target=_run_flow_worker, daemon=True)
    worker.start()

    return {
        "status": "pending",
        "connected": False,
        "message": "Opened Google sign-in in your browser. Complete consent to sync Classroom and Gmail.",
    }


def logout() -> dict:
    """Revoke local session by removing backend/token.json."""
    global _cached_email, _last_auth_error
    _cached_email = None
    _last_auth_error = None
    if TOKEN_PATH.exists():
        TOKEN_PATH.unlink()
    return {
        "status": "logged_out",
        "connected": False,
        "message": "Disconnected Google account and removed local token.",
    }
