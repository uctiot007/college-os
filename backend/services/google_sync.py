import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from database import DATA_DIR
from services import secure_store
from services.google_auth import get_credentials, has_saved_login

CACHE_TTL_SECONDS = 300
# The last Google results are kept on disk, encrypted like the token, so the app can show
# them the instant it opens and refresh in the background.
CACHE_PATH = DATA_DIR / "google_cache.bin"
_cache: Dict[str, Tuple[float, Any]] = {}
_cache_loaded = False
_cache_lock = threading.Lock()
_persist_lock = threading.Lock()  # one writer at a time for the cache file


def _ensure_cache_loaded() -> None:
    global _cache_loaded
    if _cache_loaded:
        return
    with _cache_lock:
        if _cache_loaded:
            return
        try:
            data = secure_store.read_json(CACHE_PATH)
        except Exception:
            data = None
        if isinstance(data, dict):
            for key, entry in data.items():
                if isinstance(entry, list) and len(entry) == 2 and isinstance(entry[0], (int, float)):
                    _cache.setdefault(key, (float(entry[0]), entry[1]))
        # Marked loaded only once filled, so a second thread never reads a half-loaded cache.
        _cache_loaded = True


def _persist_cache() -> None:
    with _persist_lock:
        try:
            with _cache_lock:
                snapshot = {k: [ts, data] for k, (ts, data) in _cache.items()}
            secure_store.write_json(CACHE_PATH, snapshot)
        except Exception:
            pass
MAX_COURSES = 200
MAX_COURSEWORK_PER_COURSE = 300

DEFAULT_GMAIL_QUERY = "subject:(assignment OR exam OR lecture OR deadline OR quiz OR notice)"
_gmail_prefs: Dict[str, str] = {"query": DEFAULT_GMAIL_QUERY, "domain": ""}


def set_gmail_preferences(query: Optional[str], domain: Optional[str]) -> None:
    """Personal mail filter: a Gmail search query, optionally limited to one sender domain."""
    _gmail_prefs["query"] = (query or "").strip() or DEFAULT_GMAIL_QUERY
    _gmail_prefs["domain"] = (domain or "").strip().lstrip("@")
    _ensure_cache_loaded()
    _cache.pop("emails", None)


def build_gmail_query() -> str:
    query = _gmail_prefs["query"]
    domain = _gmail_prefs["domain"]
    if domain and re.fullmatch(r"[A-Za-z0-9.-]+\.[A-Za-z]{2,}", domain):
        query = f"({query}) from:{domain}"
    return query


def _format_google_api_error(exc: HttpError, label: str) -> Tuple[str, Optional[str]]:
    raw = str(exc)
    reason = getattr(exc, "reason", None) or raw
    url_match = re.search(
        r"https://console\.developers\.google\.com/apis/api/[^\s\"']+",
        raw,
    )
    enable_url = url_match.group(0) if url_match else None
    if "accessNotConfigured" in raw or "has not been used in project" in raw:
        return (
            f"{label} is disabled on your Google Cloud project. Click Enable API, wait a few seconds, and click Retry Sync.",
            enable_url,
        )
    return (f"{label} error: {reason}", enable_url)


def clear_google_cache() -> None:
    """Forget all Google data, in memory and on disk (sign-out, account switch)."""
    global _cache_loaded
    with _cache_lock:
        _cache.clear()
        _cache_loaded = True
    secure_store.delete(CACHE_PATH)


def expire_google_cache() -> None:
    """Keep the data for instant display but make the next normal load fetch fresh data."""
    _ensure_cache_loaded()
    with _cache_lock:
        for key, (_ts, data) in list(_cache.items()):
            _cache[key] = (0.0, data)


def _get_cached(key: str, force_refresh: bool = False, allow_stale: bool = False) -> Optional[Any]:
    _ensure_cache_loaded()
    if force_refresh or key not in _cache:
        return None
    ts, data = _cache[key]
    if not allow_stale and time.time() - ts > CACHE_TTL_SECONDS:
        return None
    return data


def _set_cached(key: str, data: Any) -> Any:
    _ensure_cache_loaded()
    _cache[key] = (time.time(), data)
    _persist_cache()
    return data


def _parse_classroom_due(due_date: Optional[dict], due_time: Optional[dict]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Convert Classroom dueDate + dueTime (both UTC) into (due_iso_utc, local_date, local_time).
    When Classroom gives no time, the work is due by the end of that calendar day locally,
    so we keep the date as-is and report no time (instead of shifting it to 23:59 UTC).
    """
    if not due_date or not all(k in due_date for k in ("year", "month", "day")):
        return None, None, None

    year = int(due_date["year"])
    month = int(due_date["month"])
    day = int(due_date["day"])

    if not due_time or not any(k in due_time for k in ("hours", "minutes")):
        local_end = datetime(year, month, day, 23, 59).astimezone()
        return local_end.astimezone(timezone.utc).isoformat(), f"{year:04d}-{month:02d}-{day:02d}", None

    hours = int(due_time.get("hours", 0))
    minutes = int(due_time.get("minutes", 0))
    dt_utc = datetime(year, month, day, hours, minutes, tzinfo=timezone.utc)
    dt_local = dt_utc.astimezone()
    return dt_utc.isoformat(), dt_local.strftime("%Y-%m-%d"), dt_local.strftime("%H:%M")


def _paginate(request_fn, items_key: str, limit: int) -> List[Dict[str, Any]]:
    """Follow nextPageToken until exhausted or `limit` items are collected."""
    items: List[Dict[str, Any]] = []
    token: Optional[str] = None
    while True:
        resp = request_fn(token).execute()
        items.extend(resp.get(items_key, []))
        token = resp.get("nextPageToken")
        if not token or len(items) >= limit:
            return items[:limit]


def get_courses(force_refresh: bool = False, allow_stale: bool = False) -> Dict[str, Any]:
    if not has_saved_login():
        return {"connected": False, "courses": [], "error": None}
    cached = _get_cached("courses", force_refresh, allow_stale)
    if cached is not None:
        return {"connected": True, "courses": cached, "error": None}

    creds = get_credentials()
    if not creds:
        return {"connected": False, "courses": [], "error": None}

    try:
        service = build("classroom", "v1", credentials=creds, cache_discovery=False)
        raw_courses = _paginate(
            lambda tok: service.courses().list(courseStates=["ACTIVE"], pageSize=100, pageToken=tok),
            "courses",
            MAX_COURSES,
        )
        courses = [
            {
                "id": c.get("id"),
                "name": c.get("name", "Untitled Course"),
                "section": c.get("section") or "",
                "room": c.get("room") or "",
                "description_heading": c.get("descriptionHeading") or "",
                "alternate_link": c.get("alternateLink") or "",
                "course_state": c.get("courseState", "ACTIVE"),
            }
            for c in raw_courses
        ]
        _set_cached("courses", courses)
        return {"connected": True, "courses": courses, "error": None, "enable_url": None}
    except HttpError as exc:
        msg, enable_url = _format_google_api_error(exc, "Google Classroom API")
        return {"connected": True, "courses": [], "error": msg, "enable_url": enable_url}
    except Exception as exc:
        return {"connected": True, "courses": [], "error": str(exc), "enable_url": None}


def get_assignments(
    force_refresh: bool = False,
    allow_stale: bool = False,
    courses_res: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if has_saved_login():
        cached = _get_cached("assignments", force_refresh, allow_stale)
        if cached is not None:
            return cached
    creds = get_credentials()
    if not creds:
        return {
            "connected": False,
            "assignments": [],
            "earliest_upcoming": None,
            "error": None,
        }

    if courses_res is None:
        courses_res = get_courses(force_refresh=force_refresh, allow_stale=allow_stale)
    if courses_res.get("error"):
        return {
            "connected": True,
            "assignments": [],
            "earliest_upcoming": None,
            "error": courses_res["error"],
            "enable_url": courses_res.get("enable_url"),
        }

    courses = courses_res.get("courses", [])
    now_utc = datetime.now(timezone.utc)
    all_assignments: List[Dict[str, Any]] = []

    try:
        def fetch_course(course: Dict[str, Any]) -> List[Dict[str, Any]]:
            # One client per worker thread: the HTTP client underneath is not thread-safe.
            service = build("classroom", "v1", credentials=creds, cache_discovery=False)
            all_assignments: List[Dict[str, Any]] = []
            cid = course["id"]
            cname = course["name"]

            cw_items = _paginate(
                lambda tok: service.courses()
                .courseWork()
                .list(courseId=cid, orderBy="dueDate asc", pageSize=100, pageToken=tok),
                "courseWork",
                MAX_COURSEWORK_PER_COURSE,
            )
            if not cw_items:
                return all_assignments

            sub_by_cw: Dict[str, Dict[str, Any]] = {}
            try:
                submissions = _paginate(
                    lambda tok: service.courses()
                    .courseWork()
                    .studentSubmissions()
                    .list(courseId=cid, courseWorkId="-", pageSize=100, pageToken=tok),
                    "studentSubmissions",
                    MAX_COURSEWORK_PER_COURSE * 2,
                )
                for sub in submissions:
                    cw_id = sub.get("courseWorkId")
                    if cw_id:
                        sub_by_cw[cw_id] = sub
            except HttpError:
                pass

            for item in cw_items:
                cw_id = item.get("id")
                due_iso, local_date, local_time = _parse_classroom_due(
                    item.get("dueDate"), item.get("dueTime")
                )
                submission = sub_by_cw.get(cw_id, {})
                sub_state = submission.get("state", "CREATED")
                is_submitted = sub_state in ("TURNED_IN", "RETURNED")

                is_upcoming = False
                if due_iso:
                    due_dt = datetime.fromisoformat(due_iso)
                    is_upcoming = due_dt >= now_utc

                all_assignments.append(
                    {
                        "id": cw_id,
                        "course_id": cid,
                        "course_name": cname,
                        "title": item.get("title", "Untitled Assignment"),
                        "description": item.get("description") or "",
                        "due_iso": due_iso,
                        "due_date": local_date,
                        "due_time": local_time,
                        "max_points": item.get("maxPoints"),
                        "work_type": item.get("workType", "ASSIGNMENT"),
                        "submission_state": sub_state,
                        "is_submitted": is_submitted,
                        "late": bool(submission.get("late", False)),
                        "alternate_link": item.get("alternateLink") or "",
                        "is_upcoming": is_upcoming,
                    }
                )
            return all_assignments

        # Courses are fetched side by side instead of one after another.
        with ThreadPoolExecutor(max_workers=min(8, max(1, len(courses)))) as pool:
            for chunk in pool.map(fetch_course, courses):
                all_assignments.extend(chunk)

        # Sort: upcoming with due date first (earliest first), then past/no-due-date
        def sort_key(a: Dict[str, Any]):
            if a["due_iso"] and a["is_upcoming"]:
                return (0, a["due_iso"])
            if a["due_iso"]:
                return (1, a["due_iso"])
            return (2, "9999-12-31T23:59:59+00:00")

        all_assignments.sort(key=sort_key)

        upcoming_pending = [
            a for a in all_assignments if a["is_upcoming"] and not a["is_submitted"]
        ]
        upcoming_any = [a for a in all_assignments if a["is_upcoming"]]
        earliest = upcoming_pending[0] if upcoming_pending else (upcoming_any[0] if upcoming_any else None)

        payload = {
            "connected": True,
            "assignments": all_assignments,
            "earliest_upcoming": earliest,
            "error": None,
            "enable_url": None,
        }
        return _set_cached("assignments", payload)
    except HttpError as exc:
        msg, enable_url = _format_google_api_error(exc, "Google Classroom API")
        return {
            "connected": True,
            "assignments": [],
            "earliest_upcoming": None,
            "error": msg,
            "enable_url": enable_url,
        }
    except Exception as exc:
        return {
            "connected": True,
            "assignments": [],
            "earliest_upcoming": None,
            "error": str(exc),
            "enable_url": None,
        }


def get_college_emails(force_refresh: bool = False, allow_stale: bool = False) -> Dict[str, Any]:
    if not has_saved_login():
        return {"connected": False, "emails": [], "error": None}
    cached = _get_cached("emails", force_refresh, allow_stale)
    if cached is not None:
        return {"connected": True, "emails": cached, "error": None}

    creds = get_credentials()
    if not creds:
        return {"connected": False, "emails": [], "error": None}

    try:
        service = build("gmail", "v1", credentials=creds, cache_discovery=False)
        query = build_gmail_query()
        resp = (
            service.users()
            .messages()
            .list(userId="me", q=query, maxResults=18)
            .execute()
        )
        messages = resp.get("messages", [])

        def fetch_message(msg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            msg_id = msg.get("id")
            if not msg_id:
                return None
            svc = build("gmail", "v1", credentials=creds, cache_discovery=False)
            detail = (
                svc.users()
                .messages()
                .get(
                    userId="me",
                    id=msg_id,
                    format="metadata",
                    metadataHeaders=["Subject", "From", "Date"],
                )
                .execute()
            )
            headers = {
                h["name"].lower(): h["value"]
                for h in detail.get("payload", {}).get("headers", [])
                if "name" in h and "value" in h
            }
            internal_ms = detail.get("internalDate")
            iso_date = None
            if internal_ms:
                try:
                    dt = datetime.fromtimestamp(int(internal_ms) / 1000.0, tz=timezone.utc).astimezone()
                    iso_date = dt.isoformat()
                except Exception:
                    pass

            return (
                {
                    "id": msg_id,
                    "thread_id": detail.get("threadId"),
                    "subject": headers.get("subject", "(No Subject)"),
                    "from": headers.get("from", "Unknown Sender"),
                    "date": headers.get("date", ""),
                    "iso_date": iso_date,
                    "snippet": detail.get("snippet", ""),
                    "unread": "UNREAD" in detail.get("labelIds", []),
                }
            )

        # Message details are fetched side by side; order is kept.
        with ThreadPoolExecutor(max_workers=8) as pool:
            emails: List[Dict[str, Any]] = [e for e in pool.map(fetch_message, messages) if e]

        _set_cached("emails", emails)
        return {"connected": True, "emails": emails, "error": None, "enable_url": None}
    except HttpError as exc:
        msg, enable_url = _format_google_api_error(exc, "Gmail API")
        return {"connected": True, "emails": [], "error": msg, "enable_url": enable_url}
    except Exception as exc:
        return {"connected": True, "emails": [], "error": str(exc), "enable_url": None}
