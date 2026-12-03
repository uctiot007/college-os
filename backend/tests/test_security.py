from fastapi.testclient import TestClient

from main import app


def test_health_is_public(anon_client):
    assert anon_client.get("/health").status_code == 200


def test_api_requires_token(anon_client):
    assert anon_client.get("/api/events").status_code == 401
    assert anon_client.post("/auth/logout").status_code == 401


def test_wrong_token_rejected(anon_client):
    r = anon_client.get("/api/events", headers={"X-College-OS-Token": "nope"})
    assert r.status_code == 401


def test_valid_token_accepted(client):
    assert client.get("/api/events").status_code == 200


def test_dns_rebinding_host_rejected():
    with TestClient(app, base_url="http://evil.example.com:8000") as c:
        r = c.get("/api/events", headers={"X-College-OS-Token": "test-token-123"})
        assert r.status_code == 403


def test_foreign_origin_rejected(client):
    r = client.get("/api/events", headers={"Origin": "https://evil.example.com"})
    assert r.status_code == 403
    r = client.post("/auth/logout", headers={"Origin": "null"})
    assert r.status_code == 403


def test_same_origin_and_dev_origin_allowed(client):
    assert client.get("/api/events", headers={"Origin": "http://127.0.0.1:8000"}).status_code == 200
    assert client.get("/api/events", headers={"Origin": "http://localhost:3000"}).status_code == 200


def test_security_headers(client):
    r = client.get("/api/events")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["cache-control"] == "no-store"


def test_docs_disabled(anon_client):
    assert anon_client.get("/docs").status_code == 404
    assert anon_client.get("/openapi.json").status_code == 404


def test_cors_preflight_only_for_dev_origin(anon_client):
    ok = anon_client.options(
        "/api/events",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET",
                 "Access-Control-Request-Headers": "x-college-os-token"},
    )
    assert ok.status_code == 200
    bad = anon_client.options(
        "/api/events",
        headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "GET"},
    )
    assert bad.status_code == 403
