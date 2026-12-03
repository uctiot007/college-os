import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from services.google_auth import get_credentials

CACHE_TTL_SECONDS = 120
_cache: Dict[str, Tuple[float, Any]] = {}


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
    _cache.clear()


def _get_cached(key: str, force_refresh: bool = False) -> Optional[Any]:
    if force_refresh or key not in _cache:
        return None
    ts, data = _cache[key]
    if time.time() - ts > CACHE_TTL_SECONDS:
        return None
    return data


def _set_cached(key: str, data: Any) -> Any:
    _cache[key] = (time.time(), data)
    return data


def _parse_classroom_due(due_date: Optional[dict], due_time: Optional[dict]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Convert Classroom API dueDate (UTC date) + dueTime (UTC time) into:
      (due_iso_utc, local_date_yyyy_mm_dd, local_time_hh_mm)
    """
    if not due_date or not all(k in due_date for k in ("year", "month", "day")):
        return None, None, None

    year = int(due_date["year"])
    month = int(due_date["month"])
    day = int(due_date["day"])
    hours = int((due_time or {}).get("hours", 23))
    minutes = int((due_time or {}).get("minutes", 59))

    dt_utc = datetime(year, month, day, hours, minutes, tzinfo=timezone.utc)
    dt_local = dt_utc.astimezone()
    return dt_utc.isoformat(), dt_local.strftime("%Y-%m-%d"), dt_local.strftime("%H:%M")


def get_courses(force_refresh: bool = False) -> Dict[str, Any]:
    creds = get_credentials()
    if not creds:
        return {"connected": False, "courses": [], "error": None}

    cached = _get_cached("courses", force_refresh)
    if cached is not None:
        return {"connected": True, "courses": cached, "error": None}

    try:
        service = build("classroom", "v1", credentials=creds, cache_discovery=False)
        resp = service.courses().list(courseStates=["ACTIVE"], pageSize=50).execute()
        raw_courses = resp.get("courses", [])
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


def get_assignments(force_refresh: bool = False) -> Dict[str, Any]:
    creds = get_credentials()
    if not creds:
        return {
            "connected": False,
            "assignments": [],
            "earliest_upcoming": None,
            "error": None,
        }

    cached = _get_cached("assignments", force_refresh)
    if cached is not None:
        return cached

    courses_res = get_courses(force_refresh=force_refresh)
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
        service = build("classroom", "v1", credentials=creds, cache_discovery=False)

        for course in courses:
            cid = course["id"]
            cname = course["name"]

            cw_resp = (
                service.courses()
                .courseWork()
                .list(courseId=cid, orderBy="dueDate asc", pageSize=50)
                .execute()
            )
            cw_items = cw_resp.get("courseWork", [])
            if not cw_items:
                continue

            sub_by_cw: Dict[str, Dict[str, Any]] = {}
            try:
                sub_resp = (
                    service.courses()
                    .courseWork()
                    .studentSubmissions()
                    .list(courseId=cid, courseWorkId="-", pageSize=100)
                    .execute()
                )
                for sub in sub_resp.get("studentSubmissions", []):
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


def get_college_emails(force_refresh: bool = False) -> Dict[str, Any]:
    creds = get_credentials()
    if not creds:
        return {"connected": False, "emails": [], "error": None}

    cached = _get_cached("emails", force_refresh)
    if cached is not None:
        return {"connected": True, "emails": cached, "error": None}

    try:
        service = build("gmail", "v1", credentials=creds, cache_discovery=False)
        query = "subject:(assignment OR exam OR lecture OR deadline OR quiz OR notice)"
        resp = (
            service.users()
            .messages()
            .list(userId="me", q=query, maxResults=18)
            .execute()
        )
        messages = resp.get("messages", [])
        emails: List[Dict[str, Any]] = []

        for msg in messages:
            msg_id = msg.get("id")
            if not msg_id:
                continue
            detail = (
                service.users()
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

            emails.append(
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

        _set_cached("emails", emails)
        return {"connected": True, "emails": emails, "error": None, "enable_url": None}
    except HttpError as exc:
        msg, enable_url = _format_google_api_error(exc, "Gmail API")
        return {"connected": True, "emails": [], "error": msg, "enable_url": enable_url}
    except Exception as exc:
        return {"connected": True, "emails": [], "error": str(exc), "enable_url": None}
