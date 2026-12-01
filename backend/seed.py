import json
from datetime import date, timedelta
from sqlalchemy.orm import Session
from models import AppMeta, Event, Hobby, Reminder


def seed_initial_data(db: Session) -> None:
    """Populate tasteful starter local items once so the dashboard renders cleanly out of the box."""
    already_seeded = db.query(AppMeta).filter(AppMeta.key == "initial_seed_v1").first()
    if already_seeded:
        return

    today = date.today()
    today_str = today.isoformat()
    tomorrow_str = (today + timedelta(days=1)).isoformat()
    in_3_days = (today + timedelta(days=3)).isoformat()
    in_5_days = (today + timedelta(days=5)).isoformat()

    events = [
        Event(
            title="Systems Programming Lecture",
            date=today_str,
            time="10:30",
            end_time="11:45",
            category="lecture",
            location="LH-204",
            description="Virtual memory & page replacement policies.",
        ),
        Event(
            title="Algorithms Lab Session",
            date=tomorrow_str,
            time="14:00",
            end_time="16:00",
            category="lecture",
            location="CS Lab 3",
            description="Dynamic programming & graph shortest paths.",
        ),
        Event(
            title="Midterm Prep Study Block",
            date=in_3_days,
            time="17:00",
            end_time="19:00",
            category="exam",
            location="Central Library Quiet Zone",
            description="Review past papers and complexity proofs.",
        ),
        Event(
            title="Design Club Critique",
            date=in_5_days,
            time="18:30",
            end_time="19:30",
            category="personal",
            location="Studio B",
            description="Hardware UI & industrial minimalism showcase.",
        ),
    ]

    reminders = [
        Reminder(
            title="Review lecture slides before 4 PM",
            date=today_str,
            time="16:00",
            priority="urgent",
            completed=False,
            source="manual",
            notes="Focus on paging & TLB miss handling.",
        ),
        Reminder(
            title="Submit lab attendance sheet",
            date=today_str,
            time="18:00",
            priority="normal",
            completed=False,
            source="manual",
            notes="Verify group partner roll numbers.",
        ),
        Reminder(
            title="Sync weekly study calendar",
            date=tomorrow_str,
            time="09:00",
            priority="normal",
            completed=False,
            source="manual",
        ),
    ]

    hobbies = [
        Hobby(
            name="Analog & Minimalist Synth",
            category="Music",
            streak=5,
            target_per_week=4,
            completed_today=False,
            status="active",
            notes="Sculpt warm sub-bass patches and ambient tape loops.",
            tasks_json=json.dumps([
                {"id": "t1", "title": "Design 4-bar lo-fi chord loop", "done": True},
                {"id": "t2", "title": "Record 2 min ambient texture", "done": False},
            ]),
        ),
        Hobby(
            name="Industrial Sketching",
            category="Design",
            streak=3,
            target_per_week=3,
            completed_today=True,
            last_logged_date=today_str,
            status="active",
            notes="Dot-matrix & hardware grid studies.",
            tasks_json=json.dumps([
                {"id": "t3", "title": "Orthographic smartwatch study", "done": True},
                {"id": "t4", "title": "Ink shading exercise", "done": False},
            ]),
        ),
        Hobby(
            name="Evening 5K Run",
            category="Fitness",
            streak=7,
            target_per_week=5,
            completed_today=False,
            status="active",
            notes="Keep pace steady around 5:20/km.",
            tasks_json=json.dumps([
                {"id": "t5", "title": "Warm-up mobility (10 min)", "done": False},
                {"id": "t6", "title": "Track run 5 km", "done": False},
            ]),
        ),
        Hobby(
            name="Rust Raytracer Side-Project",
            category="Build",
            streak=2,
            target_per_week=2,
            completed_today=False,
            status="backlog",
            notes="Implement BVH bounding boxes next weekend.",
            tasks_json=json.dumps([
                {"id": "t7", "title": "Implement AABB intersection", "done": False},
            ]),
        ),
    ]

    db.add_all(events)
    db.add_all(reminders)
    db.add_all(hobbies)
    db.add(AppMeta(key="initial_seed_v1", value="true"))
    db.commit()
