"""Weekly timetable: repeating events and reminders."""
from datetime import date, timedelta


def _monday(offset_weeks=0):
    t = date.today()
    return t - timedelta(days=t.weekday()) + timedelta(weeks=offset_weeks)


def test_weekly_event_shows_every_week_until_its_end(client):
    start = _monday(-2)
    until = _monday(3)
    res = client.post("/api/events", json={
        "title": "CS201 Lecture", "date": start.isoformat(), "time": "09:00", "end_time": "10:00",
        "category": "lecture", "repeat_weekly": True, "repeat_until": until.isoformat(),
    })
    assert res.status_code == 201
    ev_id = res.json()["id"]

    dash = client.get("/api/dashboard?local_only=true").json()
    dates = [e["date"] for e in dash["events"] if e["id"] == ev_id]
    assert dates == [(start + timedelta(weeks=i)).isoformat() for i in range(6)]
    later = [e for e in dash["events"] if e["id"] == ev_id][3]
    assert later["series_date"] == start.isoformat() and later["time"] == "09:00"

    # A single day and a month both see it.
    day = _monday(1).isoformat()
    def ours(q):
        return [e for e in client.get(f"/api/events?{q}").json() if e["id"] == ev_id]

    assert len(ours(f"date={day}")) == 1
    assert not ours(f"date={(_monday(1) + timedelta(days=1)).isoformat()}")
    assert not ours(f"date={_monday(4).isoformat()}")  # after repeat_until
    assert len(ours(f"month={_monday(1).isoformat()[:7]}")) >= 1

    # Deleting removes the whole series.
    client.delete(f"/api/events/{ev_id}")
    assert not [e for e in client.get("/api/dashboard?local_only=true").json()["events"] if e["id"] == ev_id]


def test_one_off_events_are_unchanged(client):
    d = (date.today() + timedelta(days=3)).isoformat()
    ev = client.post("/api/events", json={"title": "Quiz", "date": d, "category": "exam"}).json()
    got = [e for e in client.get("/api/dashboard?local_only=true").json()["events"] if e["id"] == ev["id"]]
    assert len(got) == 1 and got[0]["date"] == d and got[0]["series_date"] is None
    client.delete(f"/api/events/{ev['id']}")


def test_weekly_reminder_moves_to_next_week_when_done_or_missed(client):
    today = date.today()
    r = client.post("/api/reminders", json={"title": "Submit lab log", "date": today.isoformat(), "time": "18:00", "repeat_weekly": True}).json()
    done = client.patch(f"/api/reminders/{r['id']}", json={"completed": True}).json()
    assert done["completed"] is False
    assert done["date"] == (today + timedelta(weeks=1)).isoformat()
    assert done["time"] == "18:00"

    # One whose day passed unticked comes back on its next week.
    old = client.post("/api/reminders", json={"title": "Gym", "date": (today - timedelta(days=9)).isoformat(), "repeat_weekly": True}).json()
    listed = {x["id"]: x for x in client.get("/api/reminders").json()}
    assert listed[old["id"]]["date"] == (today - timedelta(days=9) + timedelta(weeks=2)).isoformat()

    # A plain reminder just gets ticked off.
    plain = client.post("/api/reminders", json={"title": "Once", "date": today.isoformat()}).json()
    assert client.patch(f"/api/reminders/{plain['id']}", json={"completed": True}).json()["completed"] is True
    for x in (r, old, plain):
        client.delete(f"/api/reminders/{x['id']}")


def test_old_databases_get_the_new_columns(tmp_path):
    from sqlalchemy import create_engine, inspect, text

    from services.recurrence import ensure_columns

    eng = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE events (id INTEGER PRIMARY KEY, title VARCHAR, date VARCHAR)"))
        c.execute(text("CREATE TABLE reminders (id INTEGER PRIMARY KEY, title VARCHAR, date VARCHAR)"))
    ensure_columns(eng)
    cols = {c["name"] for c in inspect(eng).get_columns("events")}
    assert {"repeat_weekly", "repeat_until"} <= cols
    assert "repeat_weekly" in {c["name"] for c in inspect(eng).get_columns("reminders")}
    ensure_columns(eng)  # running again is harmless
