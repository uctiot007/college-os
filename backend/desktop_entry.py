import os
import sys
from pathlib import Path

import uvicorn

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app  # noqa: E402


def _exit_with_parent() -> None:
    """The desktop shell keeps our stdin open. When it goes away for any reason, including a
    crash, stdin closes and the backend exits instead of lingering in the background."""
    import threading

    def watch() -> None:
        try:
            while sys.stdin.buffer.read(1024):
                pass
        except Exception:
            pass
        os._exit(0)

    threading.Thread(target=watch, name="parent-watch", daemon=True).start()


def run() -> None:
    if os.environ.get("COLLEGE_OS_EXIT_WITH_PARENT") == "1":
        _exit_with_parent()
    port = int(os.environ.get("COLLEGE_OS_PORT", "8000"))
    host = os.environ.get("COLLEGE_OS_HOST", "127.0.0.1")
    uvicorn.run(app, host=host, port=port, log_level="warning", server_header=False, date_header=False)


if __name__ == "__main__":
    run()
