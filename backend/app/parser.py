"""Lecture d'un pack de données Discord (ZIP) et construction de l'index local."""
from __future__ import annotations

import hashlib
import json
import posixpath
import re
import zipfile
from datetime import datetime, timezone
from typing import Any, Callable

from . import store
from .config import DATA_DIR

IMAGE_EXT = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tiff", "avif"}
AVATAR_DIR = DATA_DIR / "avatars"
VIDEO_EXT = {"mp4", "webm", "mov", "mkv", "avi", "m4v"}
AUDIO_EXT = {"mp3", "wav", "ogg", "flac", "m4a", "aac"}
MSG_FILE_RE = re.compile(r"^messages(?:\.\d+)?\.json$", re.IGNORECASE)
MAX_JSON_BYTES = 120 * 1024 * 1024


def log_noop(_: str) -> None:
    pass


def normalize_ts(value: Any) -> str:
    if not value:
        return ""
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(value / 1000 if value > 1e11 else value,
                                          tz=timezone.utc).isoformat()
        except (OverflowError, OSError, ValueError):
            return ""
    text = str(value).replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return text
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def detect_kind(content_type: str | None, filename: str) -> str:
    ct = (content_type or "").lower()
    ext = posixpath.splitext(filename)[1].lstrip(".").lower()
    if ct.startswith("image/") or ext in IMAGE_EXT:
        return "image"
    if ct.startswith("video/") or ext in VIDEO_EXT:
        return "video"
    if ct.startswith("audio/") or ext in AUDIO_EXT:
        return "audio"
    return "file"


def attachment_id(url: str, filename: str) -> str:
    return hashlib.sha256((url + "\x00" + filename).encode("utf-8")).hexdigest()[:16]


def _display_name(user: dict) -> str:
    return (user.get("global_name") or user.get("username") or user.get("name") or "Inconnu")


def extract_users(value: Any, out: dict[str, dict], depth: int = 0) -> None:
    """Récupère les objets utilisateur éparpillés dans les JSON du pack."""
    if depth > 7:
        return
    if isinstance(value, list):
        for item in value[:5000]:
            extract_users(item, out, depth + 1)
    elif isinstance(value, dict):
        uid = value.get("id")
        if uid is not None and (
            value.get("username") or value.get("global_name") or
            (value.get("name") and value.get("discriminator"))
        ):
            key = str(uid)
            if key not in out:
                out[key] = {
                    "id": key,
                    "username": value.get("username") or value.get("name"),
                    "global_name": value.get("global_name"),
                    "discriminator": value.get("discriminator"),
                    "avatar": value.get("avatar") or value.get("avatar_hash"),
                }
        for child in value.values():
            if isinstance(child, (dict, list)):
                extract_users(child, out, depth + 1)


def save_account_avatar(zf: zipfile.ZipFile, names: list[str], account_id: str,
                        progress: Callable[[str], None] = log_noop) -> None:
    """Extrait l'avatar du compte (ex. Compte/avatar.png) vers data/avatars."""
    if not account_id or not account_id.isdigit():
        return
    candidates = [
        n for n in names
        if posixpath.basename(n).lower().startswith("avatar.")
        and posixpath.splitext(n)[1].lower().lstrip(".") in IMAGE_EXT
        and not n.startswith("Messages/")
    ]
    if not candidates:
        return
    name = sorted(candidates, key=len)[0]
    ext = posixpath.splitext(name)[1].lower()
    AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    try:
        (AVATAR_DIR / f"{account_id}{ext}").write_bytes(zf.read(name))
        progress(f"Avatar du compte extrait ({name})")
    except (OSError, KeyError):
        pass


def parse_export(zip_path: str, progress: Callable[[str], None] = log_noop,
                 archive_name: str | None = None) -> dict:
    store.reset_db()
    if AVATAR_DIR.is_dir():
        for stale in AVATAR_DIR.glob("*"):
            if stale.is_file():
                stale.unlink(missing_ok=True)
    writer = store.IndexWriter()
    totals = {"channels": 0, "messages": 0, "attachments": 0}

    try:
        with zipfile.ZipFile(zip_path) as zf:
            names = [n for n in zf.namelist() if not n.endswith("/")]

            def read_json(name: str) -> Any:
                try:
                    info = zf.getinfo(name)
                    if info.file_size > MAX_JSON_BYTES:
                        progress(f"Fichier ignoré (trop gros): {name}")
                        return None
                    raw = zf.read(name)
                    return json.loads(raw.decode("utf-8-sig"))
                except (KeyError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                    progress(f"JSON illisible: {name} ({exc})")
                    return None

            # --- repérage de la racine -------------------------------------
            index_candidates = [
                n for n in names
                if posixpath.basename(n).lower() == "index.json"
                and posixpath.basename(posixpath.dirname(n)).lower() == "messages"
            ]
            if not index_candidates:
                raise ValueError(
                    "Aucun dossier 'messages/index.json' trouvé dans le ZIP. "
                    "Vérifie que tu as bien sélectionné le pack Discord complet.")
            index_name = min(index_candidates, key=len)
            messages_root = posixpath.dirname(index_name)
            archive_root = posixpath.dirname(messages_root)
            progress(f"Racine du pack: {archive_root or '.'}")

            def ap(*parts: str) -> str:
                return posixpath.join(archive_root, *parts) if archive_root else posixpath.join(*parts)

            # --- compte -----------------------------------------------------
            users: dict[str, dict] = {}
            account_doc = {}
            # Recherche du fichier de compte (Account/account.json ou Compte/user.json, etc.)
            account_candidates = [
                n for n in names
                if n.lower().endswith(".json") and (
                    posixpath.basename(n).lower() in ("account.json", "user.json")
                    or any(seg.lower() in ("account", "compte", "user_data_exports")
                           for seg in posixpath.dirname(n).split("/"))
                )
            ]
            for cand in sorted(account_candidates, key=len):
                doc = read_json(cand)
                if isinstance(doc, dict) and (doc.get("user") or doc.get("id")
                                             or doc.get("relationships")):
                    account_doc = doc
                    break
            account_user = account_doc.get("user") if isinstance(account_doc, dict) else {}
            if not isinstance(account_user, dict):
                account_user = {}
            if not account_user and isinstance(account_doc, dict) and account_doc.get("id"):
                account_user = account_doc
            account_id = str(account_user.get("id") or account_doc.get("id") or "")
            account_name = (_display_name(account_user) if account_user
                            else "Moi")
            if account_id:
                users.setdefault(account_id, {
                    "id": account_id, "username": account_user.get("username"),
                    "global_name": account_user.get("global_name"),
                    "discriminator": account_user.get("discriminator"),
                    "avatar": account_user.get("avatar") or account_user.get("avatar_hash"),
                })
                save_account_avatar(zf, names, account_id, progress)

            # --- annuaire utilisateurs --------------------------------------
            extract_users(account_doc, users)
            scanned = 0
            for name in names:
                if not name.lower().endswith(".json"):
                    continue
                if name.startswith(messages_root + "/") and MSG_FILE_RE.match(
                        posixpath.basename(name)):
                    continue
                doc = read_json(name)
                if doc is not None:
                    extract_users(doc, users)
                    scanned += 1
                if scanned >= 500:
                    break
            progress(f"Annuaire: {len(users)} utilisateur(s)")

            for uid, user in users.items():
                writer.user(uid, user.get("username"), user.get("global_name"),
                            user.get("discriminator"), user.get("avatar"))

            # --- mapping des salons -----------------------------------------
            index_doc = read_json(index_name) or {}
            if isinstance(index_doc, dict):
                if "channels" in index_doc:
                    channels_meta = index_doc.get("channels")
                else:
                    # Certains packs utilisent un mapping direct id -> "nom, serveur"
                    channels_meta = index_doc
            else:
                channels_meta = None
            if isinstance(channels_meta, list):
                channels_meta = {str(c.get("id")): c for c in channels_meta if isinstance(c, dict)}
            channels_meta = channels_meta or {}

            # --- annuaire des serveurs (id -> nom, nom -> id) ---------------
            # Messages/index.json ne contient que le nom du serveur. Le dossier
            # Serveurs/index.json donne l'ID, indispensable pour un lien
            # discord.com/channels/<guild_id>/<channel_id>.
            guild_name_to_id: dict[str, str] = {}
            guild_id_to_name: dict[str, str] = {}
            for name in names:
                base = posixpath.basename(name).lower()
                parent = posixpath.basename(posixpath.dirname(name)).lower()
                if not name.lower().endswith(".json"):
                    continue
                if base == "index.json" and parent in (
                        "servers", "serveurs", "guilds", "guildes"):
                    doc = read_json(name)
                    if isinstance(doc, dict):
                        for gid, gname in doc.items():
                            if str(gid).isdigit() and isinstance(gname, str):
                                guild_name_to_id[gname] = str(gid)
                                guild_id_to_name[str(gid)] = gname
                elif base == "guild.json":
                    doc = read_json(name)
                    if isinstance(doc, dict) and str(doc.get("id") or "").isdigit():
                        gid = str(doc["id"])
                        gname = doc.get("name")
                        guild_id_to_name[gid] = gname or gid
                        if isinstance(gname, str):
                            guild_name_to_id.setdefault(gname, gid)
            progress(f"Serveurs: {len(guild_id_to_name)} identifiant(s)")

            # --- dossiers de conversations ----------------------------------
            prefix = messages_root + "/"
            channel_dirs: set[str] = set()
            for name in names:
                if name.startswith(prefix):
                    rest = name[len(prefix):]
                    if "/" in rest:
                        channel_dirs.add(rest.split("/", 1)[0])

            for channel_dir in sorted(channel_dirs):
                base = prefix + channel_dir + "/"
                channel_doc = read_json(base + "channel.json") or {}
                # L'index Discord utilise l'id sans le préfixe "c" des dossiers.
                lookup_key = channel_dir
                if channel_dir.startswith("c") and channel_dir[1:].isdigit():
                    lookup_key = channel_dir[1:]
                meta = channels_meta.get(channel_dir) or channels_meta.get(lookup_key) or {}
                if isinstance(meta, str):
                    # Format "nom, serveur" ou "Message privé avec X"
                    if "," in meta and not meta.startswith("Message"):
                        left, right = meta.split(",", 1)
                        meta = {"name": left.strip(), "guild_name": right.strip()}
                    else:
                        meta = {"name": meta}

                raw_type = channel_doc.get("type", meta.get("type", 0))
                if isinstance(raw_type, str):
                    low = raw_type.lower()
                    if "group" in low and "dm" in low:
                        ctype = "group"
                    elif "dm" in low or "private" in low:
                        ctype = "dm"
                    else:
                        ctype = "server"
                else:
                    try:
                        raw_type = int(raw_type)
                    except (TypeError, ValueError):
                        raw_type = 0
                    ctype = "dm" if raw_type == 1 else ("group" if raw_type == 3 else "server")

                guild = channel_doc.get("guild") or meta.get("guild") or {}
                guild_id = str(guild.get("id") or meta.get("guild_id") or "") or None
                guild_name = guild.get("name") or meta.get("guild_name")
                if guild_id and not guild_name:
                    guild_name = guild_id_to_name.get(guild_id)
                if ctype == "server" and not guild_id and guild_name:
                    guild_id = guild_name_to_id.get(guild_name)
                if guild_id:
                    guild_id = str(guild_id)
                    guild_name = guild_name or guild_id_to_name.get(guild_id)

                recipients: list[dict] = []
                raw_recipients = channel_doc.get("recipients")
                if raw_recipients is None:
                    raw_recipients = meta.get("recipients") or channel_doc.get("recipient_ids") or []
                for rec in raw_recipients:
                    if isinstance(rec, dict):
                        rid = str(rec.get("id") or "")
                        info = users.get(rid, rec)
                        recipients.append({
                            "id": rid,
                            "name": _display_name(info),
                            "avatar": info.get("avatar"),
                        })
                    elif rec is not None:
                        rid = str(rec)
                        info = users.get(rid, {"id": rid})
                        recipients.append({
                            "id": rid, "name": _display_name(info),
                            "avatar": info.get("avatar"),
                        })
                for rec in recipients:
                    writer.user(rec["id"], rec["name"], None, None, rec["avatar"])

                if ctype == "server":
                    name = "#" + str(channel_doc.get("name") or meta.get("name") or channel_dir)
                else:
                    name = str(channel_doc.get("name") or meta.get("name") or "")
                    if name.startswith("Message privé avec "):
                        name = name[len("Message privé avec "):]
                    if not name:
                        names_recipients = [r["name"] for r in recipients
                                            if r["id"] != account_id]
                        name = ", ".join(names_recipients) if names_recipients else f"MP {channel_dir}"

                # --- messages ------------------------------------------------
                msg_files = sorted(
                    n for n in names
                    if n.startswith(base) and MSG_FILE_RE.match(posixpath.basename(n))
                )
                count = 0
                att_count = 0
                last_ts = ""
                preview = ""
                for msg_file in msg_files:
                    doc = read_json(msg_file)
                    if doc is None:
                        continue
                    messages = doc if isinstance(doc, list) else (doc.get("messages") or [])
                    for msg in messages:
                        if not isinstance(msg, dict):
                            continue
                        mid = msg.get("ID") or msg.get("id") or msg.get("message_id") or msg.get("MessageID")
                        if not mid:
                            continue
                        mid = str(mid)
                        ts = normalize_ts(
                            msg.get("Timestamp") or msg.get("timestamp")
                            or msg.get("created_at") or msg.get("date")
                            or msg.get("sent_at"))
                        author = msg.get("author") or {}
                        if not isinstance(author, dict):
                            author = {}
                        author_id = str(author.get("id") or msg.get("author_id") or account_id)
                        user_info = users.get(author_id, author) if author else {"id": account_id}
                        author_name = _display_name(user_info) if author else account_name
                        if author_id not in users:
                            writer.user(author_id, author_name, None,
                                        author.get("discriminator"), author.get("avatar"))
                            users[author_id] = {"id": author_id, "username": author_name}
                        is_me = 1 if (not account_id or author_id == account_id) else 0
                        content = (msg.get("Contents") or msg.get("content")
                                   or msg.get("Message") or msg.get("text")
                                   or msg.get("body") or "")
                        if not isinstance(content, str):
                            content = json.dumps(content, ensure_ascii=False)
                        pinned = 1 if msg.get("pinned") else 0
                        try:
                            mtype = int(msg.get("type") or 0)
                        except (TypeError, ValueError):
                            mtype = 0

                        # Pièces jointes : liste d'objets OU chaîne d'URLs
                        att_rows: list[tuple] = []
                        raw_atts = msg.get("attachments") or msg.get("Attachments") or msg.get("Attachment")
                        if isinstance(raw_atts, str):
                            raw_atts = [u for u in raw_atts.split() if u.startswith("http")]
                        if not raw_atts:
                            raw_atts = []
                        for att in raw_atts:
                            if isinstance(att, str):
                                url = att
                                filename = posixpath.basename(url.split("?")[0]) or "attachment"
                                ctype_att = None
                                size = None
                                width = None
                                height = None
                            elif isinstance(att, dict):
                                url = att.get("url") or att.get("proxy_url")
                                if not url:
                                    continue
                                filename = str(att.get("filename") or "attachment")
                                ctype_att = att.get("content_type")
                                size = att.get("size")
                                try:
                                    size = int(size) if size is not None else None
                                except (TypeError, ValueError):
                                    size = None
                                width = att.get("width")
                                height = att.get("height")
                            else:
                                continue
                            if not url:
                                continue
                            kind = detect_kind(ctype_att, filename)
                            att_rows.append((
                                attachment_id(url, filename), mid, channel_dir, url, filename,
                                size, ctype_att, kind, width, height, ts,
                            ))

                        writer.message((
                            mid, channel_dir, ts, content, author_id or None, author_name,
                            is_me, mtype, pinned,
                            json.dumps(att_rows_to_api(att_rows), ensure_ascii=False),
                            json.dumps(msg.get("embeds") or [], ensure_ascii=False),
                        ), att_rows)

                        count += 1
                        att_count += len(att_rows)
                        if ts and (not last_ts or ts > last_ts):
                            last_ts = ts
                            flat = " ".join(content.split())[:160]
                            preview = flat or ("[Pièce jointe]" if att_rows else "")

                writer.conversation((
                    channel_dir, ctype, name, guild_id, guild_name,
                    json.dumps(recipients, ensure_ascii=False),
                    count, att_count, last_ts or None, preview or None, 0, 0,
                ))
                totals["channels"] += 1
                totals["messages"] += count
                totals["attachments"] += att_count
                progress(f"{name}: {count} message(s), {att_count} pièce(s) jointe(s)")

        writer.close()
        now = datetime.now(timezone.utc).isoformat()
        store.set_meta("imported_at", now)
        store.set_meta("archive_name", archive_name or posixpath.basename(zip_path))
        store.set_meta("account", {"id": account_id, "name": account_name})
        store.set_meta("stats", totals)
        return {"ok": True, **store.get_status(), "stats_detail": totals}
    except Exception:
        writer.close()
        raise


def att_rows_to_api(rows: list[tuple]) -> list[dict]:
    return [{
        "id": r[0], "url": r[3], "filename": r[4], "size": r[5],
        "content_type": r[6], "kind": r[7], "width": r[8], "height": r[9],
    } for r in rows]
