#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install -q -r requirements.txt

if [ ! -d web/node_modules ]; then
  (cd web && npm install)
fi
(cd web && npm run build)

echo "Discord GDPR Explorer & Cleaner → http://127.0.0.1:8000"
exec .venv/bin/uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
