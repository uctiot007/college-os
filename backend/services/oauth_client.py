"""Bring-your-own Google OAuth client.

Every student uses their own Google Cloud "Desktop app" OAuth client, so each install is
its own tiny app: no shared server, no shared database, and no 100-user cap on a single
client. The client JSON is pasted or uploaded once in the setup screen and stored
encrypted in the user's data folder.

For the original developer setup, a legacy client file in an api/ folder is still picked
up if no client has been imported.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from database import DATA_DIR
from services import secure_store

CLIENT_PATH = DATA_DIR / "oauth_client.enc"
BASE_DIR = Path(__file__).resolve().parent.parent


def _legacy_dirs() -> list[Path]:
    dirs = [DATA_DIR / "api"]
    env_dir = os.environ.get("COLLEGE_OS_API_DIR")
    if env_dir:
        dirs.append(Path(env_dir).expanduser())
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        dirs.append(Path(meipass) / "api")
    dirs.append(BASE_DIR.parent / "api")
    return dirs


def validate_client_config(raw: Any) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Return (normalised config, error). Only Desktop ("installed") clients are accepted."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return None, "That is not valid JSON. Paste the whole file you downloaded from Google Cloud."
    if not isinstance(raw, dict):
        return None, "Expected a JSON object."
    if "web" in raw and "installed" not in raw:
        return None, "This is a Web client. Create an OAuth client of type 'Desktop app' instead."
    info = raw.get("installed")
    if not isinstance(info, dict):
        return None, "Missing the 'installed' section. Create an OAuth client of type 'Desktop app'."
    client_id = str(info.get("client_id", ""))
    if not client_id.endswith(".apps.googleusercontent.com"):
        return None, "client_id does not look like a Google OAuth client ID."
    if not info.get("client_secret"):
        return None, "client_secret is missing."
    normalised = {
        "installed": {
            "client_id": client_id,
            "client_secret": info["client_secret"],
            "project_id": info.get("project_id"),
            "auth_uri": info.get("auth_uri", "https://accounts.google.com/o/oauth2/auth"),
            "token_uri": info.get("token_uri", "https://oauth2.googleapis.com/token"),
            "auth_provider_x509_cert_url": info.get(
                "auth_provider_x509_cert_url", "https://www.googleapis.com/oauth2/v1/certs"
            ),
            "redirect_uris": info.get("redirect_uris", ["http://localhost"]),
        }
    }
    return normalised, None


def _load_legacy() -> Optional[Dict[str, Any]]:
    for directory in _legacy_dirs():
        if not directory.is_dir():
            continue
        for candidate in sorted(directory.glob("*.json")):
            try:
                cfg, err = validate_client_config(candidate.read_text(encoding="utf-8"))
            except OSError:
                continue
            if cfg and not err:
                return cfg
    return None


def get_client_config() -> Optional[Dict[str, Any]]:
    stored = secure_store.read_json(CLIENT_PATH)
    if stored:
        cfg, err = validate_client_config(stored)
        if cfg and not err:
            return cfg
    return _load_legacy()


def client_source() -> Optional[str]:
    if secure_store.read_json(CLIENT_PATH):
        return "imported"
    if _load_legacy():
        return "legacy-file"
    return None


def save_client_config(raw: Any) -> Tuple[bool, Optional[str], Optional[Dict[str, Any]]]:
    cfg, err = validate_client_config(raw)
    if err or not cfg:
        return False, err, None
    secure_store.write_json(CLIENT_PATH, cfg)
    return True, None, cfg


def clear_client_config() -> None:
    secure_store.delete(CLIENT_PATH)


def credentials_configured() -> bool:
    return get_client_config() is not None


def get_project_id() -> Optional[str]:
    cfg = get_client_config()
    if not cfg:
        return None
    return cfg["installed"].get("project_id")


def masked_client_id() -> Optional[str]:
    cfg = get_client_config()
    if not cfg:
        return None
    cid = cfg["installed"]["client_id"]
    head = cid.split("-")[0]
    return f"{head[:4]}…{head[-3:]}" if len(head) > 8 else "configured"
