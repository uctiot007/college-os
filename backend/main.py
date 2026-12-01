import sys
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure backend directory is on sys.path whether invoked from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database import Base, SessionLocal, engine
from routers import auth, classroom, dashboard, events, gmail, hobbies, reminders
from seed import seed_initial_data


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="college-os API",
    version="1.0.0",
    description="Backend for college-os (Google Classroom, Gmail, Calendar, Reminders, Hobbies)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(classroom.router)
app.include_router(gmail.router)
app.include_router(events.router)
app.include_router(reminders.router)
app.include_router(hobbies.router)
app.include_router(dashboard.router)


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "college-os-backend"}
