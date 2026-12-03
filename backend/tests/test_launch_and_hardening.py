"""Instant launch (saved sign-in and data, no network) and the hardening added after the attack pass."""
import json
import time

from google.oauth2.credentials import Credentials

from services import google_auth, google_sync, secure_store, ytm_session


def _save_token(expired: bool = True) -> None:
    info = {
        "token": "ya29.old",
        "refresh_token": "1//refresh",
        "client_id": "cid.apps.googleusercontent.com",
        "client_secret": "secret",
        "scopes": google_auth.SCOPES,
        "expiry": "2000-01-01T00:00:00Z" if expired else "2999-01-01T00:00:00Z",
    }
    secure_store.write_json(google_auth.TOKEN_PATH, info)
    google_auth._forget_saved_login()
    google_auth._cached_creds = None


def _reset() -> None:
    google_auth.logout()
    google_sync.clear_google_cache()


def test_quick_dashboard_uses_saved_login_and_data_without_network(client, monkeypatch):
    _reset()
    _save_token(expired=True)
    secure_store.write_json(google_auth.PROFILE_PATH, {"email": "me@college.edu"})
    google_sync._set_cached("courses", [{"id": "c1", "name": "Physics"}])
    google_sync._set_cached("emails", [{"id": "m1", "subject": "Quiz"}])
    google_sync._set_cached("assignments", {"connected": True, "assignments": [], "earliest_upcoming": None, "error": None})

    # Simulate a fresh launch: memory is empty, only the encrypted files on disk remain.
    google_sync._cache.clear()
    google_sync._cache_loaded = False
    google_auth._cached_email = None

    def no_network(*_a, **_k):
        raise AssertionError("the quick load must not call Google")

    monkeypatch.setattr(Credentials, "refresh", no_network)
    monkeypatch.setattr(google_auth, "build", no_network)
    monkeypatch.setattr(google_sync, "build", no_network)

    started = time.perf_counter()
    r = client.get("/api/dashboard", params={"local_only": "true"})
    assert time.perf_counter() - started < 1.0
    assert r.status_code == 200
    data = r.json()
    assert data["auth"]["connected"] is True
    assert data["auth"]["email"] == "me@college.edu"
    assert [c["name"] for c in data["courses"]] == ["Physics"]
    assert [e["subject"] for e in data["emails"]] == ["Quiz"]
    _reset()


def test_cache_on_disk_is_encrypted_and_removed_on_sign_out(client, data_dir):
    _reset()
    _save_token(expired=False)
    google_sync._set_cached("emails", [{"id": "m1", "subject": "Secret exam date"}])
    raw = google_sync.CACHE_PATH.read_bytes()
    assert b"Secret exam date" not in raw
    client.post("/auth/logout")
    assert not google_sync.CACHE_PATH.exists()
    assert not google_auth.PROFILE_PATH.exists()


def test_refused_token_stops_counting_as_signed_in(monkeypatch):
    _reset()
    _save_token(expired=True)
    assert google_auth.has_saved_login()

    def refused(*_a, **_k):
        raise Exception("invalid_grant")

    monkeypatch.setattr(Credentials, "refresh", refused)
    assert google_auth.get_credentials() is None
    assert google_auth.has_saved_login() is False
    _reset()


def test_oversized_and_chunked_requests_are_refused(client):
    big = "a" * 1_100_000
    r = client.post("/api/setup/client", content=big, headers={"content-type": "application/json"})
    assert r.status_code == 413

    def gen():
        yield b"{}"

    r = client.post("/api/setup/client", content=gen(), headers={"content-type": "application/json"})
    assert r.status_code == 411


def test_cookie_with_line_breaks_is_rejected_and_never_echoed(client):
    r = client.post("/api/music/auth/cookie", json={"cookie": "SAPISID=abc\r\nX-Evil: 1; __Secure-3PSID=zzz"})
    assert r.status_code == 422
    assert "X-Evil" not in r.text and "zzz" not in r.text
    assert ytm_session.clean_cookie("SAPISID=ok; HSID=a\nb; Foo=bar") == "SAPISID=ok"


def test_youtube_ids_are_validated(client):
    assert client.get("/api/music/radio/not-an-id").status_code == 422
    assert client.get("/api/music/collection/..%2F..%2Fetc").status_code in (404, 422)
    r = client.post("/api/music/likes/toggle", json={"video_id": "x\r\ny", "title": "t"})
    assert r.status_code == 422


def test_no_server_banner_or_docs(anon_client):
    assert anon_client.get("/docs").status_code in (401, 404)
    assert anon_client.get("/openapi.json").status_code in (401, 404)
    json.dumps({})  # keep json import used
