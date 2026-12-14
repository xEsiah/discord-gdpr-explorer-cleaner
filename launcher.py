"""Lanceur Windows pour Discord GDPR Explorer & Cleaner.

Construit avec PyInstaller (--onefile). Le frontend buildé est embarqué sous
sys._MEIPASS/web/dist et servi par FastAPI.
"""
import os
import sys
import threading
import time
import webbrowser

import uvicorn


def resource_path(*parts: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.abspath(os.path.dirname(__file__)))
    return os.path.join(base, *parts)


def main() -> None:
    # Données locales à côté de l'exécutable (pas dans _MEIPASS, qui est temporaire).
    if getattr(sys, "frozen", False):
        base_dir = os.path.dirname(sys.executable)
    else:
        base_dir = os.path.abspath(os.path.dirname(__file__))

    data_dir = os.path.join(base_dir, "data")
    os.environ.setdefault("DATA_DIR", data_dir)
    os.makedirs(data_dir, exist_ok=True)
    os.makedirs(os.path.join(data_dir, "downloads"), exist_ok=True)
    os.makedirs(os.path.join(data_dir, "uploads"), exist_ok=True)

    # Frontend buildé embarqué.
    os.environ.setdefault("WEB_DIST", resource_path("web", "dist"))

    host = "127.0.0.1"
    port = 8000
    url = f"http://{host}:{port}"

    def open_browser() -> None:
        time.sleep(1.5)
        webbrowser.open(url)

    threading.Thread(target=open_browser, daemon=True).start()

    uvicorn.run(
        "backend.app.main:app",
        host=host,
        port=port,
        log_level="info",
    )


if __name__ == "__main__":
    main()
EOF