from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class EventBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = None
    end_time: Optional[str] = None
    category: str = "lecture"
    location: Optional[str] = None
    description: Optional[str] = None
    repeat_weekly: bool = False
    repeat_until: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class EventCreate(EventBase):
    pass


class EventUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = None
    end_time: Optional[str] = None
    category: Optional[str] = None
    location: Optional[str] = None
    description: Optional[str] = None
    repeat_weekly: Optional[bool] = None
    repeat_until: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class EventOut(EventBase):
    id: int
    created_at: datetime
    # For a weekly event shown on another week, the date of the first one in the series.
    series_date: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class ReminderBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=240)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = None
    priority: str = "normal"
    completed: bool = False
    source: str = "manual"
    source_ref: Optional[str] = None
    notes: Optional[str] = None
    repeat_weekly: bool = False


class ReminderCreate(ReminderBase):
    pass


class ReminderUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=240)
    date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = None
    priority: Optional[str] = None
    completed: Optional[bool] = None
    notes: Optional[str] = None
    repeat_weekly: Optional[bool] = None


class ReminderOut(ReminderBase):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class HobbyTask(BaseModel):
    id: str
    title: str
    done: bool = False


class HobbyBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    category: str = "Creative"
    streak: int = 0
    target_per_week: int = 3
    completed_today: bool = False
    last_logged_date: Optional[str] = None
    status: str = "active"
    notes: Optional[str] = None
    tasks: List[HobbyTask] = Field(default_factory=list)


class HobbyCreate(HobbyBase):
    pass


class HobbyUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=160)
    category: Optional[str] = None
    streak: Optional[int] = None
    target_per_week: Optional[int] = None
    completed_today: Optional[bool] = None
    last_logged_date: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None
    tasks: Optional[List[HobbyTask]] = None


class HobbyOut(BaseModel):
    id: int
    name: str
    category: str
    streak: int
    target_per_week: int
    completed_today: bool
    last_logged_date: Optional[str] = None
    status: str
    notes: Optional[str] = None
    tasks: List[HobbyTask] = Field(default_factory=list)
    created_at: datetime
    done_this_week: int = 0
    recent_days: List[str] = Field(default_factory=list)


class CourseNoteUpsert(BaseModel):
    course_name: str
    content: str


class CourseNoteOut(BaseModel):
    course_id: str
    course_name: str
    content: str
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class AuthStatusOut(BaseModel):
    connected: bool
    email: Optional[str] = None
    scopes: List[str] = Field(default_factory=list)
    credentials_configured: bool
    project_id: Optional[str] = None
    auth_in_progress: bool = False
    last_error: Optional[str] = None
    auth_url: Optional[str] = None


class GenericMessage(BaseModel):
    status: str
    message: str
    extra: Optional[dict[str, Any]] = None


class OAuthClientPayload(BaseModel):
    """The JSON file Google Cloud gives you for a 'Desktop app' OAuth client, as text."""

    client_json: str = Field(..., min_length=2, max_length=20000)


class BackendSettings(BaseModel):
    gmail_query: str = Field("", max_length=500)
    college_domain: str = Field("", max_length=120)
