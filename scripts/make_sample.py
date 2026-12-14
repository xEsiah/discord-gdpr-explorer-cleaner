"""Génère un faux pack Discord pour tester l'interface sans données réelles."""
from __future__ import annotations

import json
import random
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "samples" / "discord-pack-sample.zip"
BASE = "Discord Data Package"
ME = "100000000000000001"
ALICE = "200000000000000002"
BOB = "300000000000000003"
CAROL = "400000000000000004"


def user(uid: str, name: str, discr: str = "0001") -> dict:
    return {"id": uid, "username": name.lower(), "global_name": name,
            "discriminator": discr, "avatar": None}


def msg(mid: int, ts: datetime, content: str, author: dict,
        attachments: list[dict] | None = None, pinned: bool = False) -> dict:
    return {
        "id": str(1000000000000000000 + mid),
        "timestamp": ts.isoformat(),
        "content": content,
        "author": author,
        "attachments": attachments or [],
        "embeds": [],
        "pinned": pinned,
        "type": 0,
    }


def att(name: str, kind: str = "image") -> dict:
    types = {"image": "image/png", "video": "video/mp4", "file": "application/pdf"}
    return {
        "url": f"https://example.com/media/{name}",
        "proxy_url": f"https://example.com/media/{name}",
        "filename": name,
        "size": random.randint(20_000, 4_000_000),
        "content_type": types[kind],
        "width": 1280 if kind == "image" else None,
        "height": 720 if kind == "image" else None,
    }


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    users = [user(ME, "Moi"), user(ALICE, "Alice"), user(BOB, "Bob"), user(CAROL, "Carol")]
    account = {
        "user": users[0],
        "relationships": [
            {"id": ALICE, "type": 1, "user": users[1]},
            {"id": BOB, "type": 1, "user": users[2]},
            {"id": CAROL, "type": 1, "user": users[3]},
        ],
    }
    index = {"channels": {
        "111111111111111111": {"name": "alice", "type": 1},
        "222222222222222222": {"name": "Groupe test", "type": 3},
        "333333333333333333": {"name": "general", "type": 0,
                               "guild": {"id": "999999999999999999", "name": "Serveur Test"}},
    }}

    convo_dm = {
        "id": "111111111111111111", "type": 1, "name": None,
        "recipients": [users[1]],
    }
    msgs_dm = [
        msg(1, now - timedelta(days=40), "Salut Alice !", users[0]),
        msg(2, now - timedelta(days=39), "Hey, ça fait longtemps 👋", users[0]),
        msg(3, now - timedelta(days=12), "Je t'envoie la capture", users[0],
            [att("capture.png")]),
        msg(4, now - timedelta(days=2), "Voici le doc https://example.com/doc", users[0],
            [att("notes.pdf", "file")], pinned=True),
    ]
    convo_group = {
        "id": "222222222222222222", "type": 3, "name": "Groupe test",
        "recipients": [users[1], users[2], users[3]],
    }
    msgs_group = [
        msg(10, now - timedelta(days=100), "On se retrouve quand ?", users[0]),
        msg(11, now - timedelta(days=99), "Samedi soir", users[0], [att("plan.webp")]),
        msg(12, now - timedelta(days=30), "Video du weekend", users[0], [att("clip.mp4", "video")]),
    ]
    convo_server = {
        "id": "333333333333333333", "type": 0, "name": "general",
        "guild": {"id": "999999999999999999", "name": "Serveur Test"},
    }
    msgs_server = [
        msg(20, now - timedelta(days=400), "Bienvenue !", users[0]),
        msg(21, now - timedelta(days=20), "J'ai mis à jour le README", users[0]),
    ]

    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zf:
        def add(path: str, data: Any) -> None:
            zf.writestr(f"{BASE}/{path}", json.dumps(data, ensure_ascii=False, indent=2))

        add("account/account.json", account)
        add("messages/index.json", index)
        add("messages/111111111111111111/channel.json", convo_dm)
        add("messages/111111111111111111/messages.json", msgs_dm)
        add("messages/222222222222222222/channel.json", convo_group)
        add("messages/222222222222222222/messages.000.json", msgs_group)
        add("messages/333333333333333333/channel.json", convo_server)
        add("messages/333333333333333333/messages.json", msgs_server)

    print(f"Pack d'exemple créé: {OUT} ({OUT.stat().st_size} octets)")


if __name__ == "__main__":
    main()
