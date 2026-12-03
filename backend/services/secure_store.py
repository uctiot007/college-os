"""Encrypted-at-rest storage for OAuth tokens and the user's OAuth client.

The key comes from the desktop shell (COLLEGE_OS_STORE_KEY, itself protected by the
OS keychain through Electron safeStorage). Outside the desktop shell a random key
file is created next to the data with 0600 permissions. Legacy plaintext JSON files
are read once and re-written encrypted.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken

from database import DATA_DIR

_MAGIC = b"COSv1:"
_fernet: Optional[Fernet] = None


def _restrict(path: Path) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _load_key() -> bytes:
    env_key = os.environ.get("COLLEGE_OS_STORE_KEY")
    if env_key:
        # Accept any secret string; derive a proper 32-byte Fernet key from it.
        digest = hashlib.sha256(env_key.encode("utf-8")).digest()
        return base64.urlsafe_b64encode(digest)
    key_file = DATA_DIR / ".store_key"
    if key_file.exists():
        return key_file.read_bytes().strip()
    key = Fernet.generate_key()
    key_file.write_bytes(key)
    _restrict(key_file)
    return key


def _get_fernet() -> Fernet:
    global _fernet
    if _fernet is None:
        _fernet = Fernet(_load_key())
    return _fernet


def reset_for_tests() -> None:
    global _fernet
    _fernet = None


def write_json(path: Path, data: Any) -> None:
    payload = json.dumps(data).encode("utf-8")
    blob = _MAGIC + _get_fernet().encrypt(payload)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(blob)
    _restrict(tmp)
    os.replace(tmp, path)


def read_json(path: Path) -> Optional[Any]:
    if not path.exists():
        return None
    raw = path.read_bytes()
    if raw.startswith(_MAGIC):
        try:
            return json.loads(_get_fernet().decrypt(raw[len(_MAGIC):]))
        except (InvalidToken, ValueError):
            return None
    # Legacy plaintext file: migrate it to encrypted form.
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None
    write_json(path, data)
    return data


def delete(path: Path) -> None:
    if path.exists():
        path.unlink()
