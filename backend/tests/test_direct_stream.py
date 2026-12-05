"""Direct audio for songs whose uploader blocks the embedded player."""
import time

from services import ytstream


class FakeUpstream:
    def __init__(self, status=206, body=b"OggS-audio-bytes"):
        self.status_code = status
        self.body = body
        self.headers = {"Content-Type": "audio/webm", "Content-Length": str(len(body)), "Content-Range": f"bytes 0-{len(body)-1}/999"}
        self.closed = False
        self.sent_headers = None

    def iter_content(self, chunk_size=1):
        yield self.body

    def close(self):
        self.closed = True


def _fake_resolve(video_id, alt=False):
    return {"url": "https://rr1.googlevideo.com/videoplayback?expire=9999999999", "headers": {"User-Agent": "x"},
            "mime": "audio/webm", "duration": 200, "expires": 9999999999}


def test_prepare_then_stream_with_ticket_and_range(client, monkeypatch):
    seen = {}

    def fake_get(url, headers=None, **kw):
        seen["url"], seen["headers"] = url, headers
        return FakeUpstream()

    monkeypatch.setattr(ytstream, "resolve", _fake_resolve)
    monkeypatch.setattr(ytstream.requests, "get", fake_get)

    res = client.post("/api/music/stream/dQw4w9WgXcQ/prepare")
    assert res.status_code == 200, res.text
    url = res.json()["url"]
    assert url.startswith("/api/music/stream/dQw4w9WgXcQ?e=")

    # The <audio> element sends no session header: the ticket alone lets it in.
    client.headers.pop("x-college-os-token", None)
    audio = client.get(url, headers={"Range": "bytes=0-"})
    assert audio.status_code == 206
    assert audio.content == b"OggS-audio-bytes"
    assert audio.headers["content-range"].startswith("bytes 0-")
    assert seen["headers"]["Range"] == f"bytes=0-{ytstream.CHUNK_BYTES - 1}"


def test_stream_rejects_missing_forged_or_expired_tickets(client, monkeypatch):
    monkeypatch.setattr(ytstream, "resolve", _fake_resolve)
    client.headers.pop("x-college-os-token", None)
    assert client.get("/api/music/stream/dQw4w9WgXcQ").status_code == 401
    e = int(time.time()) + 60
    assert client.get(f"/api/music/stream/dQw4w9WgXcQ?e={e}&t={'0'*64}").status_code == 401
    from security import make_stream_ticket
    old = int(time.time()) - 5
    assert client.get(f"/api/music/stream/dQw4w9WgXcQ?e={old}&t={make_stream_ticket('dQw4w9WgXcQ', old)}").status_code == 401
    # A ticket for one song doesn't open another.
    t = make_stream_ticket("dQw4w9WgXcQ", e)
    assert client.get(f"/api/music/stream/aaaaaaaaaaa?e={e}&t={t}").status_code == 401
    # Tickets only open the stream route, nothing else.
    assert client.get(f"/api/music/library?e={e}&t={t}").status_code == 401


def test_prepare_reports_a_plain_error(client, monkeypatch):
    def boom(video_id, alt=False):
        raise ytstream.StreamError("This song is unavailable.")

    monkeypatch.setattr(ytstream, "resolve", boom)
    res = client.post("/api/music/stream/dQw4w9WgXcQ/prepare")
    assert res.status_code == 502
    assert res.json()["detail"] == "This song is unavailable."


def test_only_youtube_media_hosts_are_proxied():
    assert ytstream._is_youtube_media_host("https://rr3---sn-abc.googlevideo.com/videoplayback?x=1")
    assert not ytstream._is_youtube_media_host("https://evil.example/googlevideo.com")
    assert not ytstream._is_youtube_media_host("http://rr3.googlevideo.com/videoplayback")


def test_resolve_retries_with_other_format_then_with_sign_in(monkeypatch):
    calls = []

    def fake_extract(video_id, fallback, cookiefile):
        calls.append((fallback, bool(cookiefile)))
        if cookiefile:
            assert "SAPISID" in open(cookiefile).read()
            return {"url": "https://rr1.googlevideo.com/videoplayback?expire=9999999999", "ext": "webm", "duration": 200}
        raise RuntimeError("ERROR: Sign in to confirm your age")

    ytstream._cache.clear()
    monkeypatch.setattr(ytstream, "_extract", fake_extract)
    monkeypatch.setattr(ytstream, "_signed_in_cookie", lambda: "SAPISID=abc; HSID=x")
    entry = ytstream.resolve("aaaaaaaaaaa")
    assert calls == [(False, False), (True, False), (False, True)]
    assert entry["mime"] == "audio/webm"

    # Signed out: the age-restricted song explains what to do.
    ytstream._cache.clear()
    calls.clear()
    monkeypatch.setattr(ytstream, "_signed_in_cookie", lambda: None)
    import pytest
    with pytest.raises(ytstream.StreamError, match="age-restricted"):
        ytstream.resolve("bbbbbbbbbbb")
    assert calls == [(False, False), (True, False)]


def test_prefetch_resolves_upcoming_songs_once(client, monkeypatch):
    import threading

    calls = []
    gate = threading.Event()

    def fake_extract(video_id, fallback, cookiefile):
        calls.append(video_id)
        gate.wait(2)
        return {"url": "https://rr1.googlevideo.com/videoplayback?expire=9999999999", "ext": "m4a", "duration": 100}

    ytstream._cache.clear()
    monkeypatch.setattr(ytstream, "_extract", fake_extract)
    monkeypatch.setattr(ytstream, "_signed_in_cookie", lambda: None)
    res = client.post("/api/music/stream/prefetch", json={"video_ids": ["ccccccccccc", "bad id!"]})
    assert res.json() == {"queued": 1}
    # Pressing play while the prefetch is still running waits for it instead of resolving twice.
    t = threading.Thread(target=lambda: ytstream.resolve("ccccccccccc"))
    t.start()
    import time as _t
    _t.sleep(0.2)
    gate.set()
    t.join(5)
    assert calls == ["ccccccccccc"]
    assert ytstream._cache["ccccccccccc"]["mime"] == "audio/mp4"


def test_m4a_is_asked_for_first_and_only_plain_files():
    assert ytstream.audio_format().startswith("bestaudio[ext=m4a][protocol=https]")
    choices = ytstream.audio_format().split("/")
    assert all("[protocol=https]" in c for c in choices[:-1])
    assert ytstream.DOWNLOAD_FORMAT.startswith("bestaudio[ext=m4a]")


def test_open_ended_ranges_are_asked_for_in_pieces(monkeypatch):
    seen = {}

    def fake_get(url, headers=None, **kw):
        seen["range"] = headers.get("Range")
        return FakeUpstream()

    monkeypatch.setattr(ytstream, "resolve", _fake_resolve)
    monkeypatch.setattr(ytstream.requests, "get", fake_get)
    ytstream.open_stream("aaaaaaaaaaa", "bytes=100-")
    assert seen["range"] == f"bytes=100-{100 + ytstream.CHUNK_BYTES - 1}"
    ytstream.open_stream("aaaaaaaaaaa", "bytes=0-1")
    assert seen["range"] == "bytes=0-1"


def test_backup_downloads_the_song_and_serves_it_with_seeking(client, monkeypatch, tmp_path):
    monkeypatch.setattr(ytstream, "_downloads_dir", lambda: tmp_path)

    def fake_download(video_id):
        p = tmp_path / f"{video_id}.m4a"
        p.write_bytes(bytes(range(256)) * 40)
        return p

    monkeypatch.setattr(ytstream, "download", fake_download)
    res = client.post("/api/music/stream/eeeeeeeeeee/prepare?alt=true").json()
    assert res["mime"] == "audio/mp4" and res["url"].endswith("&alt=1")
    client.headers.pop("x-college-os-token", None)
    part = client.get(res["url"], headers={"Range": "bytes=10-19"})
    assert part.status_code == 206
    assert part.content == bytes(range(10, 20))
    assert part.headers["content-type"].startswith("audio/mp4")


def test_mime_types_cover_the_common_formats():
    from pathlib import Path

    for ext, mime in {"m4a": "audio/mp4", "webm": "audio/webm", "mp3": "audio/mpeg", "opus": "audio/ogg", "mp4": "video/mp4", "aac": "audio/aac", "ts": "video/mp2t"}.items():
        assert ytstream.mime_for(Path(f"x.{ext}")) == mime
