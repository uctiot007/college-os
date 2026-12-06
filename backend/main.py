import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure backend directory is on sys.path whether invoked from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from database import DATA_DIR, Base, SessionLocal, engine
from routers import auth, classroom, dashboard, events, gmail, hobbies, music, reminders, settings, setup
from routers.hobbies import migrate_legacy_streaks
from routers.settings import apply_backend_settings
from security import LocalSecurityMiddleware, resolve_api_token
from seed import seed_initial_data, seed_music_data

API_TOKEN = resolve_api_token(DATA_DIR)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    from services.recurrence import ensure_columns

    ensure_columns(engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
        seed_music_data(db)
        migrate_legacy_streaks(db)
        apply_backend_settings(db)
    finally:
        db.close()
    from services import ytstream

    ytstream.warm_up()
    yield


app = FastAPI(
    title="college-os API",
    version="1.0.0",
    description="Local-only backend for college-os. Every request needs the per-launch session token.",
    lifespan=lifespan,
    # The interactive docs would be reachable without the token; keep them off unless debugging.
    docs_url="/docs" if os.environ.get("COLLEGE_OS_DEBUG") == "1" else None,
    redoc_url=None,
    openapi_url="/openapi.json" if os.environ.get("COLLEGE_OS_DEBUG") == "1" else None,
)

# Only the Next.js dev server needs CORS; the desktop app is same-origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[] if os.environ.get("COLLEGE_OS_FRONTEND_DIR") else ["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["content-type", "x-college-os-token"],
)
# Added last so it runs first: host, origin and token checks before anything else.
app.add_middleware(
    LocalSecurityMiddleware,
    token=API_TOKEN,
    allow_dev_origins=not os.environ.get("COLLEGE_OS_FRONTEND_DIR"),
)

for r in (auth, setup, settings, classroom, gmail, events, reminders, hobbies, music, dashboard):
    app.include_router(r.router)


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "college-os-backend"}


# In packaged desktop mode, serve the static Next.js export from the same localhost origin
_frontend_dir_env = os.environ.get("COLLEGE_OS_FRONTEND_DIR")
if _frontend_dir_env:
    _frontend_path = Path(_frontend_dir_env).expanduser().resolve()
    if _frontend_path.is_dir():
        app.mount("/", StaticFiles(directory=str(_frontend_path), html=True), name="frontend")
