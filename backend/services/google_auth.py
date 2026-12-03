"""Google (Classroom + Gmail) sign-in for this install only.

Uses the user's own OAuth client (services.oauth_client) and keeps the resulting token
encrypted in the local data folder (services.secure_store). Nothing leaves the machine
except the calls to Google itself.
"""
import os
import threading
from typing import Optional

# Google normalises equivalent Classroom scopes; relax oauthlib's strict equality check.
os.environ.setdefault("OAUTHLIB_RELAX_TOKEN_SCOPE", "1")

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build

from database import DATA_DIR
from services import secure_store
from services.oauth_client import (
    credentials_configured,
    get_client_config,
    get_project_id,
)

TOKEN_PATH = DATA_DIR / "token.json"  # encrypted in place on first read
PROFILE_PATH = DATA_DIR / "google_profile.bin"  # the signed-in address, so launch needs no network

SCOPES = [
    "https://www.googleapis.com/auth/classroom.courses.readonly",
    "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly",
    "https://www.googleapis.com/auth/gmail.readonly",
]

_auth_lock = threading.Lock()
_creds_lock = threading.Lock()
_auth_in_progress = False
_last_auth_error: Optional[str] = None
_cached_email: Optional[str] = None
_cached_creds: Optional[Credentials] = None

_saved_login: Optional[bool] = None


def has_saved_login() -> bool:
    """True when a usable sign-in is saved on disk. No network, so it is instant at launch."""
    global _saved_login
    if _cached_creds is not None:
        return True
    if _saved_login is None:
        try:
            info = secure_store.read_json(TOKEN_PATH)
            _saved_login = bool(
                info
                and info.get("refresh_token")
                and _has_required_scopes(Credentials.from_authorized_user_info(info))
            )
        except Exception:
            _saved_login = False
    return _saved_login


def _saved_email() -> Optional[str]:
    try:
        data = secure_store.read_json(PROFILE_PATH)
    except Exception:
        return None
    return data.get("email") if isinstance(data, dict) else None


__all__ = [
    "credentials_configured",
    "get_project_id",
    "get_credentials",
    "get_auth_status",
    "start_oauth_login",
    "logout",
    "SCOPES",
]


def _has_required_scopes(creds: Credentials) -> bool:
    granted = set(creds.scopes or [])
    has_courses = "https://www.googleapis.com/auth/classroom.courses.readonly" in granted
    has_gmail = "https://www.googleapis.com/auth/gmail.readonly" in granted
    has_coursework = bool(
        granted
        & {
            "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly",
            "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
        }
    )
    return has_courses and has_gmail and has_coursework


def get_credentials() -> Optional[Credentials]:
    """Return valid credentials, refreshing at most once at a time across threads."""
    global _cached_creds
    with _creds_lock:
        creds = _cached_creds
        if creds is None:
            info = secure_store.read_json(TOKEN_PATH)
            if not info:
                return None
            try:
                creds = Credentials.from_authorized_user_info(info)
            except Exception:
                return None
            if not _has_required_scopes(creds):
                return None
            _cached_creds = creds

        if creds.valid:
            return creds
        if creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
                secure_store.write_json(TOKEN_PATH, _creds_to_info(creds))
                return creds
            except Exception:
                _cached_creds = None
                _mark_login_unusable()
                return None
        return None


def _forget_saved_login() -> None:
    global _saved_login
    _saved_login = None


def _mark_login_unusable() -> None:
    """The saved token was refused by Google: stop reporting it as signed in."""
    global _saved_login
    _saved_login = False


def _creds_to_info(creds: Credentials) -> dict:
    import json

    return json.loads(creds.to_json())


def get_connected_email(creds: Optional[Credentials]) -> Optional[str]:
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
        if _cached_email:
            secure_store.write_json(PROFILE_PATH, {"email": _cached_email})
        return _cached_email
    except Exception:
        return None


def get_auth_status(fast: bool = False) -> dict:
    """Sign-in state. `fast` answers from what is saved on disk without calling Google, so the
    app shows the account the moment it opens; a normal call then confirms it in the background."""
    if fast and has_saved_login():
        return {
            "connected": True,
            "email": _cached_email or _saved_email(),
            "scopes": list(_cached_creds.scopes) if (_cached_creds and _cached_creds.scopes) else SCOPES,
            "credentials_configured": credentials_configured(),
            "project_id": get_project_id(),
            "auth_in_progress": _auth_in_progress,
            "last_error": _last_auth_error,
        }
    creds = get_credentials()
    connected = bool(creds and creds.valid)
    email = get_connected_email(creds) if connected else None
    scopes = list(creds.scopes) if (creds and creds.scopes) else (SCOPES if connected else [])
    return {
        "connected": connected,
        "email": email,
        "scopes": scopes,
        "credentials_configured": credentials_configured(),
        "project_id": get_project_id(),
        "auth_in_progress": _auth_in_progress,
        "last_error": _last_auth_error,
    }


def _run_flow_worker(client_config: dict) -> None:
    global _auth_in_progress, _last_auth_error, _cached_email, _cached_creds
    try:
        flow = InstalledAppFlow.from_client_config(client_config, SCOPES)
        creds = flow.run_local_server(
            host="127.0.0.1",
            port=0,
            open_browser=True,
            timeout_seconds=180,
            access_type="offline",
            prompt="select_account consent",
            success_message="college-os is connected. You can close this tab and return to the app.",
        )
        secure_store.write_json(TOKEN_PATH, _creds_to_info(creds))
        with _creds_lock:
            _cached_creds = creds
        _cached_email = None
        _forget_saved_login()
        secure_store.delete(PROFILE_PATH)
        get_connected_email(creds)
        _last_auth_error = None
    except Exception as exc:
        _last_auth_error = str(exc)
    finally:
        with _auth_lock:
            _auth_in_progress = False


def start_oauth_login() -> dict:
    global _auth_in_progress, _last_auth_error

    client_config = get_client_config()
    if not client_config:
        _last_auth_error = "No Google OAuth client yet. Open Setup and add your client file."
        return {"status": "error", "connected": False, "message": _last_auth_error}

    existing = get_credentials()
    if existing and existing.valid:
        return {"status": "connected", "connected": True, "message": "Google account is already connected."}

    with _auth_lock:
        if _auth_in_progress:
            return {
                "status": "pending",
                "connected": False,
                "message": "Google sign-in is already open in your browser.",
            }
        _auth_in_progress = True
        _last_auth_error = None

    threading.Thread(target=_run_flow_worker, args=(client_config,), daemon=True).start()
    return {
        "status": "pending",
        "connected": False,
        "message": "Opened Google sign-in in your browser. Approve access to sync Classroom and Gmail.",
    }


def logout() -> dict:
    global _cached_email, _last_auth_error, _cached_creds
    _cached_email = None
    _last_auth_error = None
    with _creds_lock:
        _cached_creds = None
    secure_store.delete(TOKEN_PATH)
    secure_store.delete(PROFILE_PATH)
    _forget_saved_login()
    return {"status": "logged_out", "connected": False, "message": "Disconnected Google and deleted the local token."}
