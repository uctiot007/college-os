import hashlib

import pytest

from services import ytm_session


COOKIE = "SID=a; HSID=b; SSID=c; APISID=d; SAPISID=secret123; __Secure-3PAPISID=secret123; NID=google; _ga=tracker"


def test_clean_cookie_keeps_only_youtube_auth_cookies():
    cleaned = ytm_session.clean_cookie("Cookie: " + COOKIE)
    assert "SAPISID=secret123" in cleaned
    assert "NID=" not in cleaned and "_ga=" not in cleaned


def test_sapisid_hash_matches_youtube_format():
    expected = hashlib.sha1(b"1700000000 secret123 https://music.youtube.com").hexdigest()
    assert ytm_session.sapisid_hash("secret123", now=1700000000) == f"SAPISIDHASH 1700000000_{expected}"


def test_auth_headers_require_sapisid():
    with pytest.raises(ytm_session.SessionExpired):
        ytm_session.auth_headers("SID=a")
    h = ytm_session.auth_headers(COOKIE)
    assert h["Authorization"].startswith("SAPISIDHASH ")
    assert h["Origin"] == "https://music.youtube.com"


def test_parse_account_menu():
    data = {"actions": [{"openPopupAction": {"popup": {"multiPageMenuRenderer": {"header": {
        "activeAccountHeaderRenderer": {
            "accountName": {"runs": [{"text": "Music Me"}]},
            "channelHandle": {"runs": [{"text": "@musicme"}]},
            "accountPhoto": {"thumbnails": [{"url": "a"}, {"url": "b"}]},
        }}}}}}]}
    info = ytm_session.parse_account_menu(data)
    assert info == {"account_name": "Music Me", "account_handle": "@musicme", "account_photo": "b"}


def _menu(name):
    return {"x": {"activeAccountHeaderRenderer": {"accountName": {"simpleText": name}}}}


def test_cookie_sign_in_flow_and_separate_from_google(client, monkeypatch):
    calls = []

    def fake_post(endpoint, body, cookie=None, timeout=10):
        calls.append(endpoint)
        if endpoint == "account/account_menu":
            return _menu("Music Account")
        if endpoint == "browse" and body.get("browseId") == "VLLM":
            return {"contents": [{"musicResponsiveListItemRenderer": {
                "flexColumns": [
                    {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Song A"}]}}},
                    {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Artist A"}]}}},
                ],
                "playlistItemData": {"videoId": "vid00000001"},
            }}]}
        return {}

    monkeypatch.setattr(ytm_session, "_post", fake_post)
    r = client.post("/api/music/auth/cookie", json={"cookie": COOKIE})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["connected"] is True and body["channel_title"] == "Music Account"

    # Stored encrypted, not in plain text.
    raw = ytm_session.SESSION_PATH.read_text()
    assert raw.startswith("COSv1:") and "secret123" not in raw

    lib = client.get("/api/music/library?refresh=true").json()
    assert [t["video_id"] for t in lib["yt_likes"]] == ["vid00000001"]
    assert lib["yt_likes"][0]["title"] == "Song A"

    # Classroom/Gmail sign-in state is untouched by the music account.
    st = client.get("/api/setup/status").json()
    assert st["youtube_connected"] is True and st["google_connected"] is False

    r = client.post("/api/music/auth/logout")
    assert r.json()["connected"] is False
    assert not ytm_session.SESSION_PATH.exists()


def test_cookie_without_sapisid_is_rejected(client):
    r = client.post("/api/music/auth/cookie", json={"cookie": "PREF=hl=en; YSC=abc123"})
    assert r.status_code == 422
