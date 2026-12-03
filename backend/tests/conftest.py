import os
import sys
import tempfile
from pathlib import Path

import pytest

_TMP = tempfile.mkdtemp(prefix="college-os-test-")
os.environ["COLLEGE_OS_DATA_DIR"] = _TMP
os.environ["COLLEGE_OS_API_TOKEN"] = "test-token-123"
os.environ["COLLEGE_OS_STORE_KEY"] = "unit-test-store-key"
os.environ.pop("COLLEGE_OS_DEMO_DATA", None)

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402

from main import app  # noqa: E402

TOKEN = "test-token-123"
BASE = "http://127.0.0.1:8000"


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return Path(_TMP)


@pytest.fixture()
def client():
    with TestClient(app, base_url=BASE) as c:
        c.headers.update({"X-College-OS-Token": TOKEN})
        yield c


@pytest.fixture()
def anon_client():
    with TestClient(app, base_url=BASE) as c:
        yield c
