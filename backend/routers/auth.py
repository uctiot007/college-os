from fastapi import APIRouter
from schemas import AuthStatusOut
from services.google_auth import get_auth_status, logout, start_oauth_login
from services.google_sync import clear_google_cache

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/status", response_model=AuthStatusOut)
def auth_status():
    return get_auth_status()


@router.post("/login")
def auth_login():
    return start_oauth_login()


@router.post("/logout")
def auth_logout():
    clear_google_cache()
    return logout()
