import json

from services import secure_store
from services.oauth_client import validate_client_config

GOOD = {
    "installed": {
        "client_id": "1234567890-abcdefg.apps.googleusercontent.com",
        "client_secret": "GOCSPX-test",
        "project_id": "my-college-os",
        "redirect_uris": ["http://localhost"],
    }
}


def test_secure_store_roundtrip_is_encrypted(data_dir):
    path = data_dir / "roundtrip.json"
    secure_store.write_json(path, {"refresh_token": "super-secret"})
    raw = path.read_bytes()
    assert b"super-secret" not in raw
    assert raw.startswith(b"COSv1:")
    assert secure_store.read_json(path) == {"refresh_token": "super-secret"}


def test_legacy_plaintext_token_is_migrated(data_dir):
    path = data_dir / "legacy.json"
    path.write_text(json.dumps({"token": "abc"}))
    assert secure_store.read_json(path) == {"token": "abc"}
    assert path.read_bytes().startswith(b"COSv1:")


def test_validate_client_config():
    cfg, err = validate_client_config(json.dumps(GOOD))
    assert err is None and cfg["installed"]["project_id"] == "my-college-os"
    _, err = validate_client_config({"web": GOOD["installed"]})
    assert "Desktop app" in err
    _, err = validate_client_config("not json")
    assert err
    _, err = validate_client_config({"installed": {"client_id": "x", "client_secret": "y"}})
    assert err


def test_setup_flow(client, data_dir):
    status = client.get("/api/setup/status").json()
    assert status["google_connected"] is False

    bad = client.post("/api/setup/client", json={"client_json": '{"web": {}}'})
    assert bad.status_code == 422

    ok = client.post("/api/setup/client", json={"client_json": json.dumps(GOOD)})
    assert ok.status_code == 200
    body = ok.json()
    assert body["client_configured"] is True
    assert body["project_id"] == "my-college-os"
    assert "GOCSPX" not in ok.text  # secret never echoed back
    assert b"GOCSPX" not in (data_dir / "oauth_client.enc").read_bytes()

    gone = client.delete("/api/setup/client").json()
    assert gone["client_source"] in (None, "legacy-file")


def test_backend_settings_roundtrip(client):
    r = client.put("/api/settings", json={"gmail_query": "label:college", "college_domain": "iitb.ac.in"})
    assert r.status_code == 200
    from services.google_sync import build_gmail_query

    assert build_gmail_query() == "(label:college) from:iitb.ac.in"
    client.put("/api/settings", json={"gmail_query": "", "college_domain": ""})
    assert "assignment" in build_gmail_query()
