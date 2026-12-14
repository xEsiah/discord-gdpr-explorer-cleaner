"""Index SQLite local du pack Discord exporté."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime
from typing import Any, Iterable

from .config import DB_PATH, DATA_DIR

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS users (
    id           TEXT PRIMARY KEY,
    username     TEXT,
    global_name  TEXT,
    discriminator TEXT,
    avatar       TEXT
);
CREATE TABLE IF NOT EXISTS conversations (
    id              TEXT PRIMARY KEY,
    type            TEXT NOT NULL,
    name            TEXT NOT NULL,
    guild_id        TEXT,
    guild_name      TEXT,
    participants    TEXT NOT NULL DEFAULT '[]',
    message_count   INTEGER NOT NULL DEFAULT 0,
    attachment_count INTEGER NOT NULL DEFAULT 0,
    last_ts         TEXT,
    last_preview    TEXT,
    ignored         INTEGER NOT NULL DEFAULT 0,
    processed       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
    id           TEXT PRIMARY KEY,
    channel_id   TEXT NOT NULL,
    ts           TEXT NOT NULL,
    content      TEXT NOT NULL DEFAULT '',
    author_id    TEXT,
    author_name  TEXT NOT NULL DEFAULT '',
    is_me        INTEGER NOT NULL DEFAULT 1,
    type         INTEGER NOT NULL DEFAULT 0,
    pinned       INTEGER NOT NULL DEFAULT 0,
    attachments  TEXT NOT NULL DEFAULT '[]',
    embeds       TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_messages_channel_ts ON messages(channel_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts DESC);
CREATE INDEX IF NOT EXISTS idx_messages_author ON messages(author_id);
CREATE TABLE IF NOT EXISTS attachments (
    id           TEXT PRIMARY KEY,
    message_id   TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    url          TEXT NOT NULL,
    filename     TEXT NOT NULL,
    size         INTEGER,
    content_type TEXT,
    kind         TEXT NOT NULL,
    width        INTEGER,
    height       INTEGER,
    ts           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_channel ON attachments(channel_id);
CREATE INDEX IF NOT EXISTS idx_attachments_kind ON attachments(kind);
CREATE INDEX IF NOT EXISTS idx_attachments_ts ON attachments(ts DESC);
"""


@contextmanager
def connect():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        for col in ("ignored", "processed"):
            try:
                conn.execute(f"ALTER TABLE conversations ADD COLUMN {col} INTEGER NOT NULL DEFAULT 0")
            except sqlite3.OperationalError:
                pass


def reset_db() -> None:
    with connect() as conn:
        conn.executescript("""
            DROP TABLE IF EXISTS meta;
            DROP TABLE IF EXISTS users;
            DROP TABLE IF EXISTS conversations;
            DROP TABLE IF EXISTS messages;
            DROP TABLE IF EXISTS attachments;
        """)
        conn.executescript(SCHEMA)


def set_meta(key: str, value: Any) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO meta(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value, ensure_ascii=False)),
        )


def get_meta(key: str, default: Any = None) -> Any:
    with connect() as conn:
        row = conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    if row is None:
        return default
    try:
        return json.loads(row["value"])
    except (TypeError, ValueError):
        return row["value"]


class IndexWriter:
    """Écrit en lot pour rester rapide sur de gros exports."""

    def __init__(self, batch_size: int = 1000) -> None:
        self.batch_size = batch_size
        self.users: list[tuple] = []
        self.conversations: list[tuple] = []
        self.messages: list[tuple] = []
        self.attachments: list[tuple] = []
        self.conn = sqlite3.connect(DB_PATH, timeout=60)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.executescript(SCHEMA)

    def user(self, uid: str, username: str | None, global_name: str | None,
             discriminator: str | None, avatar: str | None) -> None:
        self.users.append((str(uid), username, global_name, discriminator, avatar))
        if len(self.users) >= self.batch_size:
            self._flush_users()

    def conversation(self, row: tuple) -> None:
        self.conversations.append(row)
        if len(self.conversations) >= self.batch_size:
            self._flush_conversations()

    def message(self, row: tuple, attachments: Iterable[tuple]) -> None:
        self.messages.append(row)
        self.attachments.extend(attachments)
        if len(self.messages) >= self.batch_size:
            self._flush_messages()

    def _flush_users(self) -> None:
        if not self.users:
            return
        self.conn.executemany(
            "INSERT OR REPLACE INTO users(id, username, global_name, discriminator, avatar) "
            "VALUES(?,?,?,?,?)", self.users)
        self.users.clear()

    def _flush_conversations(self) -> None:
        if not self.conversations:
            return
        self.conn.executemany(
            "INSERT OR REPLACE INTO conversations(id, type, name, guild_id, guild_name, "
            "participants, message_count, attachment_count, last_ts, last_preview, ignored, processed) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", self.conversations)
        self.conversations.clear()

    def _flush_messages(self) -> None:
        if not self.messages:
            return
        self.conn.executemany(
            "INSERT OR REPLACE INTO messages(id, channel_id, ts, content, author_id, "
            "author_name, is_me, type, pinned, attachments, embeds) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            self.messages)
        self.messages.clear()
        if self.attachments:
            self.conn.executemany(
                "INSERT OR REPLACE INTO attachments(id, message_id, channel_id, url, filename, "
                "size, content_type, kind, width, height, ts) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                self.attachments)
            self.attachments.clear()

    def close(self) -> None:
        self._flush_users()
        self._flush_messages()
        self._flush_conversations()
        self.conn.commit()
        self.conn.close()


# ---------------------------------------------------------------------------
# Helpers de lecture
# ---------------------------------------------------------------------------

def _normalize_date(value: str | None, end: bool = False) -> str | None:
    if not value:
        return None
    value = value.strip()
    if len(value) == 10:
        return value + ("T23:59:59.999999+00:00" if end else "T00:00:00+00:00")
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    return value


def _like(term: str) -> str:
    return "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


_AVATAR_EXTS = (".png", ".jpg", ".jpeg", ".gif", ".webp")


def _local_avatar_url(user_id: str) -> str | None:
    """Avatar extrait du pack (fichier local servi par l'API), s'il existe."""
    if not user_id or not user_id.isdigit():
        return None
    folder = DATA_DIR / "avatars"
    for ext in _AVATAR_EXTS:
        if (folder / f"{user_id}{ext}").is_file():
            return f"/api/avatar/{user_id}"
    return None


def _avatar_url(user_id: str | None, avatar_hash: str | None) -> str | None:
    if not user_id:
        return None
    uid = str(user_id)
    local = _local_avatar_url(uid)
    if local:
        return local
    if avatar_hash:
        # Les avatars animés utilisent un hash préfixé par "a_" et sont des GIF.
        ext = "gif" if str(avatar_hash).startswith("a_") else "png"
        return f"https://cdn.discordapp.com/avatars/{uid}/{avatar_hash}.{ext}?size=128"
    return None


def _avatar_map(conn: sqlite3.Connection, ids: Iterable[str | None]) -> dict[str, str | None]:
    wanted = sorted({str(uid) for uid in ids if uid and str(uid).isdigit()})
    if not wanted:
        return {}
    placeholders = ",".join("?" for _ in wanted)
    rows = conn.execute(
        f"SELECT id, avatar FROM users WHERE id IN ({placeholders})", wanted).fetchall()
    return {row["id"]: row["avatar"] for row in rows}


def _enrich_participants(participants: Any, avatars: dict[str, str | None] | None = None) -> list[dict]:
    """Ajoute les URLs d'avatar aux participants stockés en JSON."""
    if not isinstance(participants, list):
        return []
    out: list[dict] = []
    for participant in participants:
        if not isinstance(participant, dict):
            continue
        item = dict(participant)
        uid = str(item.get("id") or "")
        if uid.isdigit():
            item["avatar"] = item.get("avatar") or (avatars or {}).get(uid)
            item["avatar_url"] = _avatar_url(uid, item.get("avatar"))
        out.append(item)
    return out


def _real_id(value: str | None) -> str:
    """Les dossiers du pack sont préfixés par "c" (ex. c155...), l'id Discord réel ne l'a pas."""
    if not value:
        return ""
    text = str(value)
    if text.startswith("c") and text[1:].isdigit():
        return text[1:]
    return text


def _discord_links(cid: str, ctype: str, guild_id: str | None,
                   participants: list[dict] | None = None,
                   account_id: str | None = None,
                   message_id: str | None = None) -> dict:
    """Liens web + application Discord.

    Discord n'ouvre un salon que si le client peut le résoudre :
    - serveur : ``/channels/<guild_id>/<channel_id>`` (le guild_id est obligatoire) ;
    - MP/groupe : ``/channels/@me/<channel_id>``. Le lien vers un message précis
      est plus fiable, car c'est le format officiellement copié par Discord
      (« Copier le lien du message ») et il force le chargement du MP.
    """
    rid = _real_id(cid)
    rgid = _real_id(guild_id)
    is_private = ctype in ("dm", "group")
    if is_private:
        base_web = f"https://discord.com/channels/@me/{rid}"
        base_app = f"discord://-/channels/@me/{rid}"
    elif rgid:
        base_web = f"https://discord.com/channels/{rgid}/{rid}"
        base_app = f"discord://-/channels/{rgid}/{rid}"
    else:
        # Serveur quitté et guild_id introuvable dans le pack : un lien
        # @me/<channel_id> ouvrirait le client dans le vide. On n'en génère pas.
        base_web = None
        base_app = None

    message_web = f"{base_web}/{message_id}" if base_web and message_id else None
    message_app = f"{base_app}/{message_id}" if base_app and message_id else None

    profile = None
    profile_app = None
    if is_private:
        for participant in participants or []:
            uid = str(participant.get("id") or "")
            if uid.isdigit() and uid != str(account_id or ""):
                profile = f"https://discord.com/users/{uid}"
                profile_app = f"discord://-/users/{uid}"
                break

    return {
        "discord_url": base_web,
        "discord_app_url": base_app,
        "discord_message_url": message_web,
        "discord_message_app_url": message_app,
        "discord_profile_url": profile,
        "discord_profile_app_url": profile_app,
    }


def _row_to_message(row: sqlite3.Row, avatars: dict[str, str | None] | None = None) -> dict:
    author_id = row["author_id"]
    avatar_hash = (avatars or {}).get(str(author_id)) if author_id else None
    return {
        "id": row["id"],
        "channel_id": row["channel_id"],
        "timestamp": row["ts"],
        "content": row["content"],
        "author_id": author_id,
        "author_name": row["author_name"],
        "author_avatar_url": _avatar_url(str(author_id) if author_id else None, avatar_hash),
        "is_me": bool(row["is_me"]),
        "type": row["type"],
        "pinned": bool(row["pinned"]),
        "attachments": json.loads(row["attachments"] or "[]"),
        "embeds": json.loads(row["embeds"] or "[]"),
    }


def _row_to_attachment(row: sqlite3.Row, with_context: bool = False) -> dict:
    out = {
        "id": row["id"],
        "message_id": row["message_id"],
        "channel_id": row["channel_id"],
        "url": row["url"],
        "filename": row["filename"],
        "size": row["size"],
        "content_type": row["content_type"],
        "kind": row["kind"],
        "width": row["width"],
        "height": row["height"],
        "timestamp": row["ts"],
    }
    if with_context:
        out["channel_name"] = row["channel_name"]
        out["author_name"] = row["author_name"]
    return out


def get_status() -> dict:
    with connect() as conn:
        counts = {}
        for table in ("conversations", "messages", "attachments", "users"):
            counts[table[:-1] if table != "users" else "users"] = conn.execute(
                f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    account = get_meta("account")
    return {
        "imported": bool(get_meta("imported_at")),
        "archive_name": get_meta("archive_name"),
        "imported_at": get_meta("imported_at"),
        "stats": {
            "conversations": counts["conversation"],
            "messages": counts["message"],
            "attachments": counts["attachment"],
            "users": counts["users"],
        },
        "account": account,
    }


def list_conversations(kind: str = "all", q: str = "", sort: str = "recent",
                       limit: int = 100, offset: int = 0) -> dict:
    where: list[str] = []
    params: list[Any] = []
    if kind == "ignored":
        where.append("ignored=1")
    elif kind == "processed":
        where.append("processed=1")
    elif kind in ("dm", "group", "server"):
        where.append("type=?")
        params.append(kind)
        where.append("ignored=0")
        where.append("processed=0")
    else:
        where.append("ignored=0")
        where.append("processed=0")
    if q:
        where.append("(LOWER(name) LIKE LOWER(?) OR LOWER(COALESCE(guild_name,'')) LIKE LOWER(?))")
        params.extend([_like(q), _like(q)])
    clause = (" WHERE " + " AND ".join(where)) if where else ""
    order = {
        "recent": "last_ts DESC",
        "count": "message_count DESC",
        "name": "name COLLATE NOCASE ASC",
    }.get(sort, "last_ts DESC")
    with connect() as conn:
        total = conn.execute(
            f"SELECT COUNT(*) FROM conversations{clause}", params).fetchone()[0]
        rows = conn.execute(
            "SELECT *, (SELECT id FROM messages m WHERE m.channel_id=conversations.id "
            "ORDER BY m.ts DESC, m.id DESC LIMIT 1) AS last_msg_id "
            f"FROM conversations{clause} ORDER BY {order} LIMIT ? OFFSET ?",
            (*params, limit, offset)).fetchall()
        participants_by_id = {
            r["id"]: json.loads(r["participants"] or "[]") for r in rows}
        avatars = _avatar_map(conn, [
            p.get("id") for parts in participants_by_id.values() for p in parts
            if isinstance(p, dict)])
    account = get_meta("account") or {}
    account_id = str(account.get("id") or "")

    def _participants(cid: str) -> list[dict]:
        return _enrich_participants(participants_by_id.get(cid), avatars)

    def _conversation_avatar(parts: list[dict]) -> str | None:
        for participant in parts:
            uid = str(participant.get("id") or "")
            if uid.isdigit() and uid != account_id and participant.get("avatar_url"):
                return participant["avatar_url"]
        for participant in parts:
            if participant.get("avatar_url"):
                return participant["avatar_url"]
        return None

    items = []
    for r in rows:
        parts = _participants(r["id"])
        links = _discord_links(r["id"], r["type"], r["guild_id"], parts, account_id,
                               r["last_msg_id"])
        items.append({
            "id": r["id"], "type": r["type"], "name": r["name"],
            "guild_name": r["guild_name"],
            "guild_id": r["guild_id"],
            "ignored": bool(r["ignored"]),
            "processed": bool(r["processed"]),
            "participants": parts,
            "avatar_url": _conversation_avatar(parts),
            "message_count": r["message_count"],
            "attachment_count": r["attachment_count"],
            "last_message_at": r["last_ts"],
            "last_message_preview": r["last_preview"],
            "last_message_id": r["last_msg_id"],
            **links,
        })
    return {"items": items, "total": total}


def get_conversation(channel_id: str) -> dict | None:
    with connect() as conn:
        r = conn.execute(
            "SELECT *, (SELECT id FROM messages m WHERE m.channel_id=conversations.id "
            "ORDER BY m.ts DESC, m.id DESC LIMIT 1) AS last_msg_id "
            "FROM conversations WHERE id=?", (channel_id,)).fetchone()
        if not r:
            return None
        raw_participants = json.loads(r["participants"] or "[]")
        avatars = _avatar_map(
            conn, [p.get("id") for p in raw_participants if isinstance(p, dict)])
    account = get_meta("account") or {}
    account_id = str(account.get("id") or "")
    parts = _enrich_participants(raw_participants, avatars)
    links = _discord_links(r["id"], r["type"], r["guild_id"], parts, account_id,
                           r["last_msg_id"])
    avatar_url = next((p["avatar_url"] for p in parts
                       if str(p.get("id") or "") != account_id and p.get("avatar_url")), None)
    if not avatar_url:
        avatar_url = next((p["avatar_url"] for p in parts if p.get("avatar_url")), None)
    return {
        "id": r["id"], "type": r["type"], "name": r["name"],
        "guild_id": r["guild_id"], "guild_name": r["guild_name"],
        "participants": parts,
        "avatar_url": avatar_url,
        "message_count": r["message_count"], "attachment_count": r["attachment_count"],
        "last_message_at": r["last_ts"], "last_message_preview": r["last_preview"],
        "last_message_id": r["last_msg_id"],
        **links,
    }


def set_conversation_state(channel_id: str, *, ignored: bool | None = None,
                           processed: bool | None = None) -> None:
    sets: list[str] = []
    params: list[Any] = []
    if ignored is not None:
        sets.append("ignored=?")
        params.append(1 if ignored else 0)
    if processed is not None:
        sets.append("processed=?")
        params.append(1 if processed else 0)
    if not sets:
        return
    params.append(channel_id)
    with connect() as conn:
        conn.execute(f"UPDATE conversations SET {', '.join(sets)} WHERE id=?", params)


def mark_processed(channel_ids: list[str] | None) -> None:
    if not channel_ids:
        return
    with connect() as conn:
        conn.executemany(
            "UPDATE conversations SET processed=1 WHERE id=?",
            [(cid,) for cid in set(channel_ids)])


def get_messages(channel_id: str, limit: int = 50, before: str | None = None,
                 after: str | None = None, q: str = "") -> dict:
    where = ["channel_id=?"]
    params: list[Any] = [channel_id]
    if before:
        where.append("ts < ?")
        params.append(before)
    if after:
        where.append("ts > ?")
        params.append(after)
    if q:
        where.append("content LIKE ? ESCAPE '\\'")
        params.append(_like(q))
    clause = " WHERE " + " AND ".join(where)
    with connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM messages{clause} ORDER BY ts DESC, id DESC LIMIT ?",
            (*params, limit + 1)).fetchall()
        avatars = _avatar_map(conn, [r["author_id"] for r in rows])
    has_more = len(rows) > limit
    return {"items": [_row_to_message(r, avatars) for r in rows[:limit]],
            "has_more": has_more}


def _message_filters(filters: dict, alias: str = "m") -> tuple[str, list[Any]]:
    where: list[str] = []
    params: list[Any] = []
    q = filters.get("q")
    if q:
        where.append(f"{alias}.content LIKE ? ESCAPE '\\'")
        params.append(_like(q))
    frm = _normalize_date(filters.get("from"))
    if frm:
        where.append(f"{alias}.ts >= ?")
        params.append(frm)
    to = _normalize_date(filters.get("to"), end=True)
    if to:
        where.append(f"{alias}.ts <= ?")
        params.append(to)
    min_id = filters.get("min_id")
    if min_id:
        where.append(f"{alias}.id >= ?")
        params.append(str(min_id))
    max_id = filters.get("max_id")
    if max_id:
        where.append(f"{alias}.id <= ?")
        params.append(str(max_id))
    has = filters.get("has") or "all"
    if has == "file":
        where.append(f"EXISTS (SELECT 1 FROM attachments a WHERE a.message_id={alias}.id)")
    elif has == "image":
        where.append(f"EXISTS (SELECT 1 FROM attachments a WHERE a.message_id={alias}.id AND a.kind='image')")
    elif has == "link":
        where.append(f"({alias}.content LIKE '%http://%' OR {alias}.content LIKE '%https://%')")
    if not filters.get("include_pinned", False):
        where.append(f"{alias}.pinned=0")
    return (" AND ".join(where), params)


def search_messages(q: str = "", kind: str = "all", channel_id: str | None = None,
                    from_: str | None = None, to: str | None = None,
                    has: str = "all", limit: int = 50, offset: int = 0) -> dict:
    filters = {"q": q, "from": from_, "to": to, "has": has}
    clause, params = _message_filters(filters)
    where = [clause] if clause else []
    if channel_id:
        where.append("m.channel_id=?")
        params.append(channel_id)
    if kind in ("dm", "group", "server"):
        where.append("c.type=?")
        params.append(kind)
    sql_where = (" WHERE " + " AND ".join(where)) if where else ""
    join = " FROM messages m LEFT JOIN conversations c ON c.id=m.channel_id"
    with connect() as conn:
        total = conn.execute("SELECT COUNT(*)" + join + sql_where, params).fetchone()[0]
        rows = conn.execute(
            "SELECT m.*, c.name AS channel_name" + join + sql_where +
            " ORDER BY m.ts DESC, m.id DESC LIMIT ? OFFSET ?",
            (*params, limit, offset)).fetchall()
        avatars = _avatar_map(conn, [r["author_id"] for r in rows])
    items = []
    for r in rows:
        item = _row_to_message(r, avatars)
        item["channel_name"] = r["channel_name"]
        items.append(item)
    return {"items": items, "total": total}


def list_attachments(channel_id: str | None = None, kind: str = "all", q: str = "",
                     from_: str | None = None, to: str | None = None,
                     limit: int = 60, offset: int = 0) -> dict:
    where: list[str] = []
    params: list[Any] = []
    if channel_id:
        where.append("a.channel_id=?")
        params.append(channel_id)
    if kind in ("image", "video", "audio", "file"):
        where.append("a.kind=?")
        params.append(kind)
    if q:
        where.append("LOWER(a.filename) LIKE LOWER(?) ESCAPE '\\'")
        params.append(_like(q))
    frm = _normalize_date(from_)
    if frm:
        where.append("a.ts >= ?")
        params.append(frm)
    to_val = _normalize_date(to, end=True)
    if to_val:
        where.append("a.ts <= ?")
        params.append(to_val)
    clause = (" WHERE " + " AND ".join(where)) if where else ""
    base = (" FROM attachments a LEFT JOIN conversations c ON c.id=a.channel_id "
            "LEFT JOIN messages m ON m.id=a.message_id")
    with connect() as conn:
        total = conn.execute("SELECT COUNT(*)" + base + clause, params).fetchone()[0]
        rows = conn.execute(
            "SELECT a.*, c.name AS channel_name, m.author_name AS author_name" + base +
            clause + " ORDER BY a.ts DESC, a.id DESC LIMIT ? OFFSET ?",
            (*params, limit, offset)).fetchall()
    return {"items": [_row_to_attachment(r, True) for r in rows], "total": total}


def attachments_for_filters(attachment_ids: list[str] | None, channel_id: str | None,
                            kind: str, q: str) -> list[dict]:
    where: list[str] = []
    params: list[Any] = []
    if attachment_ids is not None:
        if not attachment_ids:
            return []
        where.append("a.id IN (%s)" % ",".join("?" for _ in attachment_ids))
        params.extend(attachment_ids)
    if channel_id:
        where.append("a.channel_id=?")
        params.append(channel_id)
    if kind in ("image", "video", "audio", "file"):
        where.append("a.kind=?")
        params.append(kind)
    if q:
        where.append("LOWER(a.filename) LIKE LOWER(?) ESCAPE '\\'")
        params.append(_like(q))
    clause = (" WHERE " + " AND ".join(where)) if where else ""
    with connect() as conn:
        rows = conn.execute(
            "SELECT a.*, c.name AS channel_name, m.author_name AS author_name "
            "FROM attachments a LEFT JOIN conversations c ON c.id=a.channel_id "
            "LEFT JOIN messages m ON m.id=a.message_id" + clause +
            " ORDER BY a.ts DESC", params).fetchall()
    return [_row_to_attachment(r, True) for r in rows]


def messages_for_delete(channel_ids: list[str] | None, message_ids: list[str] | None,
                        filters: dict, author_id: str | None) -> list[dict]:
    """Messages envoyés par le propriétaire, sélection explicite ou filtres."""
    where: list[str] = ["m.is_me=1"]
    params: list[Any] = []
    if message_ids is not None:
        if not message_ids:
            return []
        where.append("m.id IN (%s)" % ",".join("?" for _ in message_ids))
        params.extend(message_ids)
    if channel_ids:
        where.append("m.channel_id IN (%s)" % ",".join("?" for _ in channel_ids))
        params.extend(channel_ids)
    if author_id:
        where.append("m.author_id=?")
        params.append(author_id)
    clause, extra = _message_filters(filters)
    if clause:
        where.append(clause)
        params.extend(extra)
    regex = filters.get("regex")
    with connect() as conn:
        rows = conn.execute(
            "SELECT m.*, c.name AS channel_name, c.guild_id AS guild_id, c.type AS conversation_type "
            "FROM messages m LEFT JOIN conversations c ON c.id=m.channel_id "
            "WHERE " + " AND ".join(where) + " ORDER BY m.ts DESC", params).fetchall()
    items = []
    for r in rows:
        item = _row_to_message(r)
        item["channel_name"] = r["channel_name"]
        item["guild_id"] = r["guild_id"]
        item["conversation_type"] = r["conversation_type"]
        if regex:
            try:
                import re
                if not re.search(regex, item["content"] or "", re.IGNORECASE):
                    continue
            except re.error:
                pass
        items.append(item)
    return items
