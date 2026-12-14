"""API locale Discord GDPR Explorer & Cleaner."""
from __future__ import annotations

import csv
import io
import json
import shutil
import tempfile
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import jobs, parser, store
from .config import CONFIRM_PHRASE, DATA_DIR, DISCORD_API, VERSION, WEB_DIST

app = FastAPI(title="Discord GDPR Explorer & Cleaner", version=VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

store.init_db()
DATA_DIR.mkdir(parents=True, exist_ok=True)


class DeleteRequest(BaseModel):
    mode: str = "archive"
    channel_ids: list[str] | None = None
    message_ids: list[str] | None = None
    author_id: str | None = None
    filters: dict[str, Any] = Field(default_factory=dict)
    dry_run: bool = True
    confirm_phrase: str | None = None
    delete_delay_ms: int = 1000
    search_delay_ms: int = 30000
    max_attempts: int = 2
    jitter: bool = True
    pause_every: int = 0
    pause_ms: int = 5000


class DownloadRequest(BaseModel):
    attachment_ids: list[str] | None = None
    channel_id: str | None = None
    kind: str = "all"
    q: str = ""


@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION}


@app.get("/api/status")
def status():
    return store.get_status()


@app.post("/api/import")
async def import_archive(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".zip"):
        raise HTTPException(400, "Le fichier doit être un .zip")
    upload_dir = DATA_DIR / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkstemp(prefix="pack-", suffix=".zip", dir=upload_dir)[1])
    try:
        with tmp.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)

        def progress(line: str) -> None:
            print(f"[import] {line}", flush=True)

        result = await run_in_threadpool(parser.parse_export, str(tmp), progress, file.filename)
        return result
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"Import impossible: {exc}") from exc
    finally:
        tmp.unlink(missing_ok=True)


@app.get("/api/avatar/{user_id}")
def avatar(user_id: str):
    if not user_id.isdigit():
        raise HTTPException(status_code=404, detail="Avatar introuvable")
    folder = DATA_DIR / "avatars"
    for ext, media in ((".png", "image/png"), (".jpg", "image/jpeg"),
                       (".jpeg", "image/jpeg"), (".gif", "image/gif"),
                       (".webp", "image/webp")):
        path = folder / f"{user_id}{ext}"
        if path.is_file():
            return FileResponse(path, media_type=media,
                                headers={"Cache-Control": "public, max-age=86400"})
    raise HTTPException(status_code=404, detail="Avatar introuvable")


@app.get("/api/conversations")
def conversations(
    type: str = Query("all", pattern="^(all|dm|group|server|ignored|processed)$"),
    q: str = "",
    sort: str = Query("recent", pattern="^(recent|count|name)$"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    return store.list_conversations(type, q, sort, limit, offset)


@app.patch("/api/conversations/{channel_id}")
def update_conversation(channel_id: str, body: dict):
    ignored = body.get("ignored")
    processed = body.get("processed")
    if ignored is None and processed is None:
        raise HTTPException(400, "ignored ou processed requis.")
    store.set_conversation_state(
        channel_id,
        ignored=None if ignored is None else bool(ignored),
        processed=None if processed is None else bool(processed),
    )
    return {"ok": True}


@app.get("/api/conversations/{channel_id}/messages")
def messages(
    channel_id: str,
    limit: int = Query(50, ge=1, le=200),
    before: str | None = None,
    after: str | None = None,
    q: str = "",
):
    return store.get_messages(channel_id, limit, before, after, q)


@app.get("/api/search")
def search(
    q: str = "",
    type: str = Query("all", pattern="^(all|dm|group|server)$"),
    channel_id: str | None = None,
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    has: str = Query("all", pattern="^(all|file|image|link)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    return store.search_messages(q, type, channel_id, from_, to, has, limit, offset)


@app.get("/api/attachments")
def attachments(
    channel_id: str | None = None,
    kind: str = Query("all", pattern="^(all|image|video|audio|file)$"),
    q: str = "",
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    limit: int = Query(60, ge=1, le=300),
    offset: int = Query(0, ge=0),
):
    return store.list_attachments(channel_id, kind, q, from_, to, limit, offset)


@app.get("/api/stats")
def stats():
    """Statistiques globales sur le pack importé."""
    with store.connect() as conn:
        total_messages = conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        total_attachments = conn.execute("SELECT COUNT(*) FROM attachments").fetchone()[0]
        total_conversations = conn.execute("SELECT COUNT(*) FROM conversations").fetchone()[0]

        # Messages par conversation
        by_conv = conn.execute(
            "SELECT c.id, c.name, c.type, COUNT(m.id) AS n "
            "FROM conversations c LEFT JOIN messages m ON m.channel_id = c.id "
            "GROUP BY c.id ORDER BY n DESC"
        ).fetchall()

        # Pièces jointes par type
        by_kind = conn.execute(
            "SELECT kind, COUNT(*) AS n FROM attachments GROUP BY kind ORDER BY n DESC"
        ).fetchall()

        # Messages par mois
        by_month = conn.execute(
            "SELECT substr(ts, 1, 7) AS month, COUNT(*) AS n "
            "FROM messages GROUP BY month ORDER BY month"
        ).fetchall()

        # Premier et dernier message
        first = conn.execute("SELECT MIN(ts) FROM messages").fetchone()[0]
        last = conn.execute("SELECT MAX(ts) FROM messages").fetchone()[0]

        # Taille totale des pièces jointes
        total_size = conn.execute("SELECT COALESCE(SUM(size), 0) FROM attachments").fetchone()[0]

    return {
        "totals": {
            "conversations": total_conversations,
            "messages": total_messages,
            "attachments": total_attachments,
            "attachment_bytes": total_size,
        },
        "by_conversation": [
            {"id": r["id"], "name": r["name"], "type": r["type"], "messages": r["n"]}
            for r in by_conv
        ],
        "by_attachment_kind": [{"kind": r["kind"], "count": r["n"]} for r in by_kind],
        "by_month": [{"month": r["month"], "count": r["n"]} for r in by_month],
        "first_message_at": first,
        "last_message_at": last,
    }


@app.get("/api/export")
def export_data(
    format: str = Query("json", pattern="^(json|csv)$"),
    channel_id: str | None = None,
    q: str = "",
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    has: str = Query("all", pattern="^(all|file|image|link)$"),
):
    """Exporte les messages filtrés en JSON ou CSV (téléchargement)."""
    messages = store.search_messages(q, "all", channel_id, from_, to, has, limit=100000, offset=0)
    items = messages["items"]

    if format == "json":
        payload = json.dumps(items, ensure_ascii=False, indent=2)
        return StreamingResponse(
            io.StringIO(payload),
            media_type="application/json",
            headers={"Content-Disposition": "attachment; filename=undiscord-messages.json"},
        )

    # CSV
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "channel_id", "timestamp", "author", "is_me", "content",
                     "attachments", "pinned"])
    for m in items:
        writer.writerow([
            m["id"],
            m["channel_id"],
            m["timestamp"],
            m["author_name"],
            "1" if m["is_me"] else "0",
            (m["content"] or "").replace("\n", " "),
            "; ".join(a.get("filename", "") for a in (m.get("attachments") or [])),
            "1" if m.get("pinned") else "0",
        ])
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=undiscord-messages.csv"},
    )


@app.post("/api/jobs/download")
def create_download(body: DownloadRequest):
    job_id = jobs.manager.create_download(
        attachment_ids=body.attachment_ids,
        channel_id=body.channel_id,
        kind=body.kind,
        q=body.q,
    )
    return {"job_id": job_id}


@app.post("/api/jobs/delete")
def create_delete(body: DeleteRequest, x_discord_token: str | None = Header(default=None)):
    if not x_discord_token:
        raise HTTPException(400, "Header X-Discord-Token manquant.")
    if body.mode not in ("archive", "scan"):
        raise HTTPException(400, "mode doit valoir 'archive' ou 'scan'.")
        # pas de check : décocher dry-run suffit pour une suppression réelle.
        pass
    if body.mode == "archive" and not store.get_meta("imported_at"):
        raise HTTPException(400, "Importe d'abord un pack Discord pour le mode archive.")
    job_id = jobs.manager.create_delete(body=body.model_dump(), token=x_discord_token)
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    job = jobs.manager.get(job_id)
    if not job:
        raise HTTPException(404, "Job introuvable.")
    return job


@app.post("/api/jobs/{job_id}/stop")
def stop_job(job_id: str):
    if not jobs.manager.stop(job_id):
        raise HTTPException(404, "Job introuvable.")
    return {"ok": True}


@app.get("/api/jobs/{job_id}/file")
def download_job_file(job_id: str):
    path = jobs.manager.file_path(job_id)
    if not path or not path.exists():
        raise HTTPException(404, "Aucun fichier pour ce job.")
    name = (jobs.manager.get(job_id) or {}).get("result", {}).get("filename") or path.name
    return FileResponse(path, filename=name, media_type="application/zip")


@app.post("/api/token/check")
def token_check(x_discord_token: str | None = Header(default=None)):
    if not x_discord_token:
        raise HTTPException(400, "Header X-Discord-Token manquant.")
    try:
        with httpx.Client(timeout=10, headers={"Authorization": x_discord_token,
                                               "User-Agent": "UnDiscordExplorer/1.0"}) as client:
            resp = client.get(f"{DISCORD_API}/users/@me")
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"Discord injoignable: {exc}") from exc
    if resp.status_code != 200:
        raise HTTPException(401, "Token invalide ou expiré.")
    data = resp.json()
    return {"ok": True, "id": data.get("id"),
            "username": data.get("global_name") or data.get("username")}


# --- SPA ------------------------------------------------------------------
if (WEB_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    candidate = (WEB_DIST / full_path).resolve()
    if WEB_DIST in candidate.parents and candidate.is_file():
        return FileResponse(candidate)
    index = WEB_DIST / "index.html"
    if index.exists():
        return FileResponse(index)
    return HTMLResponse(
        "<h1>Discord GDPR Explorer & Cleaner</h1><p>Le frontend n'est pas encore compilé. "
        "Lance <code>npm install &amp;&amp; npm run build</code> dans <code>web/</code>.</p>"
    )
