import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data"))
DB_PATH = DATA_DIR / "undiscord.sqlite3"
DOWNLOAD_DIR = DATA_DIR / "downloads"
WEB_DIST = Path(os.environ.get("WEB_DIST", ROOT / "web" / "dist"))
SAMPLE_DIR = DATA_DIR / "samples"

VERSION = "1.0.0"
DISCORD_API = "https://discord.com/api/v9"
CONFIRM_PHRASE = "DELETE"
