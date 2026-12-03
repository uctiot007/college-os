"""Local API hardening.

The backend only ever listens on 127.0.0.1, but "localhost only" is not a security
boundary on its own: any web page can try to talk to it (CSRF, DNS rebinding) and
any local process can call it. Three layers close that gap:

1. Host allowlist  - rejects DNS-rebinding requests whose Host is not 127.0.0.1/localhost.
2. Origin check    - rejects browser requests coming from any other web origin.
3. Session token   - every /api and /auth call must carry X-College-OS-Token, a random
                     secret generated per launch by the desktop shell (or per data dir
                     in dev). Requiring a custom header also forces a CORS preflight,
                     which foreign origins fail.

It also stamps security headers (CSP etc.) on every response.
"""
from __future__ import annotations

import hmac
import os
import secrets
from pathlib import Path
from typing import Iterable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

TOKEN_HEADER = "x-college-os-token"
PROTECTED_PREFIXES = ("/api", "/auth")
ALLOWED_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
DEV_ORIGINS = {"http://localhost:3000", "http://127.0.0.1:3000"}

CONTENT_SECURITY_POLICY = "; ".join(
    [
        "default-src 'self'",
        # Next.js static export inlines its bootstrap payload, so inline scripts are needed.
        "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https://i.ytimg.com https://*.ytimg.com https://*.ggpht.com https://*.googleusercontent.com",
        "font-src 'self' data:",
        "connect-src 'self'",
        "media-src 'self' blob:",
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
}


def resolve_api_token(data_dir: Path) -> str:
    """Token from the desktop shell, else a persistent per-data-dir dev token (0600)."""
    env_token = os.environ.get("COLLEGE_OS_API_TOKEN")
    if env_token:
        return env_token
    token_file = data_dir / ".api_token"
    if token_file.exists():
        existing = token_file.read_text(encoding="utf-8").strip()
        if existing:
            return existing
    token = secrets.token_hex(32)
    token_file.write_text(token, encoding="utf-8")
    try:
        os.chmod(token_file, 0o600)
    except OSError:
        pass
    return token


def _host_only(host_header: str) -> str:
    host = host_header.strip().lower()
    if host.startswith("["):
        return host.split("]")[0] + "]"
    return host.split(":")[0]


class LocalSecurityMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, token: str, extra_origins: Iterable[str] = ()):  # type: ignore[no-untyped-def]
        super().__init__(app)
        self.token = token
        self.extra_origins = set(extra_origins)

    def _origin_allowed(self, request: Request, origin: str) -> bool:
        if origin in self.extra_origins or origin in DEV_ORIGINS:
            return True
        host = request.headers.get("host", "")
        return origin in {f"http://{host}", f"https://{host}"}

    async def dispatch(self, request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        host = request.headers.get("host", "")
        if _host_only(host) not in ALLOWED_HOSTS:
            return JSONResponse({"detail": "Host not allowed"}, status_code=403)

        origin = request.headers.get("origin")
        if origin and origin != "null" and not self._origin_allowed(request, origin):
            return JSONResponse({"detail": "Origin not allowed"}, status_code=403)
        if origin == "null":
            return JSONResponse({"detail": "Origin not allowed"}, status_code=403)

        path = request.url.path
        if request.method != "OPTIONS" and path.startswith(PROTECTED_PREFIXES):
            supplied = request.headers.get(TOKEN_HEADER, "")
            if not supplied or not hmac.compare_digest(supplied, self.token):
                return JSONResponse({"detail": "Missing or invalid session token"}, status_code=401)

        response = await call_next(request)
        for key, value in SECURITY_HEADERS.items():
            response.headers.setdefault(key, value)
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY
        if path.startswith(PROTECTED_PREFIXES):
            response.headers["Cache-Control"] = "no-store"
        return response
