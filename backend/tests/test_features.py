from datetime import date, timedelta

from routers.hobbies import compute_streak
from services.google_sync import _parse_classroom_due


def test_compute_streak_breaks_on_gap():
    today = date(2026, 12, 3)
    days = {"2026-12-03", "2026-12-02", "2026-12-01", "2026-11-28"}
    assert compute_streak(days, today) == 3
    # Not logged today yet: streak still counts up to yesterday.
    assert compute_streak({"2026-12-02", "2026-12-01"}, today) == 2
    # Missed yesterday and today: streak is broken.
    assert compute_streak({"2026-12-01"}, today) == 0


def test_hobby_checkin_toggle(client):
    h = client.post("/api/hobbies", json={"name": "Guitar", "category": "Music"}).json()
    assert h["streak"] == 0 and h["completed_today"] is False
    h = client.post(f"/api/hobbies/{h['id']}/checkin").json()
    assert h["streak"] == 1 and h["completed_today"] is True and h["done_this_week"] == 1
    h = client.post(f"/api/hobbies/{h['id']}/checkin").json()
    assert h["streak"] == 0 and h["completed_today"] is False
    # Derived fields cannot be forged through PATCH.
    h = client.patch(f"/api/hobbies/{h['id']}", json={"streak": 99, "completed_today": True}).json()
    assert h["streak"] == 0
    assert client.delete(f"/api/hobbies/{h['id']}").status_code == 200


def test_due_date_without_time_keeps_calendar_day():
    iso, local_date, local_time = _parse_classroom_due({"year": 2026, "month": 12, "day": 10}, None)
    assert local_date == "2026-12-10" and local_time is None and iso
    iso, local_date, local_time = _parse_classroom_due(
        {"year": 2026, "month": 12, "day": 10}, {"hours": 18, "minutes": 30}
    )
    assert iso.startswith("2026-12-10T18:30") and local_time is not None


def test_events_and_reminders_crud(client):
    today = date.today().isoformat()
    ev = client.post("/api/events", json={"title": "Exam", "date": today, "category": "exam"}).json()
    rem = client.post("/api/reminders", json={"title": "Revise", "date": today}).json()
    conv = client.post(f"/api/reminders/{rem['id']}/to-event")
    assert conv.status_code == 201
    dash = client.get("/api/dashboard?local_only=true").json()
    assert dash["auth"]["connected"] is False
    assert any(e["title"] == "Exam" for e in dash["events"])
    assert dash["counts"]["active_reminders"] >= 1
    client.delete(f"/api/events/{ev['id']}")


def test_fresh_install_has_no_demo_data(client):
    assert client.get("/api/hobbies").json() == [] or all(
        h["name"] != "Analog & Minimalist Synth" for h in client.get("/api/hobbies").json()
    )


def test_music_library_cached_only_never_calls_youtube(client, monkeypatch):
    from services import ytm_session

    monkeypatch.setattr(ytm_session, "is_signed_in", lambda: True)
    monkeypatch.setattr(ytm_session, "_lib_cache", None)

    def boom(*a, **k):
        raise AssertionError("should not call YouTube Music")

    monkeypatch.setattr(ytm_session, "_post", boom)
    r = client.get("/api/music/library?cached_only=true")
    assert r.status_code == 200
    assert r.json()["yt_likes"] == []


def test_ytmusic_cache_is_bounded():
    from services import ytmusic

    for i in range(ytmusic.CACHE_MAX_ENTRIES + 50):
        ytmusic._cached_set(f"k{i}", i)
    assert len(ytmusic._cache) == ytmusic.CACHE_MAX_ENTRIES
