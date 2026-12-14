"""Test de fumée: import du pack d'exemple + endpoints principaux."""
from __future__ import annotations

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from backend.app.main import app  # noqa: E402

SAMPLE = ROOT / "data" / "samples" / "discord-pack-sample.zip"


def check(label: str, condition: bool, detail: str = "") -> None:
    print(("  OK  " if condition else " FAIL ") + label + (f" — {detail}" if detail else ""))
    if not condition:
        raise SystemExit(1)


def main() -> None:
    if not SAMPLE.exists():
        raise SystemExit("Pack d'exemple absent. Lance d'abord scripts/make_sample.py")
    client = TestClient(app)

    r = client.get("/api/health")
    check("health", r.status_code == 200 and r.json()["ok"])

    with SAMPLE.open("rb") as fh:
        r = client.post("/api/import", files={"file": ("pack.zip", fh, "application/zip")})
    check("import HTTP 200", r.status_code == 200, r.text[:300])
    data = r.json()
    check("3 conversations", data["stats"]["conversations"] == 3, str(data["stats"]))
    check("9 messages", data["stats"]["messages"] == 9, str(data["stats"]))
    check("4 pièces jointes", data["stats"]["attachments"] == 4, str(data["stats"]))

    convs = client.get("/api/conversations").json()
    check("liste conversations", convs["total"] == 3)
    types = sorted(c["type"] for c in convs["items"])
    check("types dm/group/server", types == ["dm", "group", "server"], str(types))

    dm = next(c for c in convs["items"] if c["type"] == "dm")
    msgs = client.get(f"/api/conversations/{dm['id']}/messages").json()
    check("messages du MP", len(msgs["items"]) == 4, str(len(msgs["items"])))
    check("tous les messages sont 'me'", all(m["is_me"] for m in msgs["items"]))

    s = client.get("/api/search", params={"q": "README"}).json()
    check("recherche globale", s["total"] == 1, str(s["total"]))
    s2 = client.get("/api/search", params={"has": "image"}).json()
    check("recherche has:image", s2["total"] >= 1, str(s2["total"]))

    atts = client.get("/api/attachments", params={"kind": "image"}).json()
    check("galerie images", atts["total"] == 2, str(atts["total"]))

    r = client.post("/api/jobs/delete", json={"dry_run": False}, headers={"X-Discord-Token": "x"})
    check("confirmation obligatoire", r.status_code == 400, r.text[:120])

    r = client.post("/api/jobs/delete",
                    json={"dry_run": True, "filters": {}},
                    headers={"X-Discord-Token": "fake-token"})
    check("job dry-run créé", r.status_code == 200, r.text[:200])
    job_id = r.json()["job_id"]
    for _ in range(30):
        job = client.get(f"/api/jobs/{job_id}").json()
        if job["status"] != "running":
            break
        time.sleep(0.05)
    check("dry-run terminé", job["status"] == "done", job["status"])
    check("8 messages ciblés (épinglé exclu)", job["progress"]["total"] == 8,
          str(job["progress"]))

    r = client.post("/api/jobs/download", json={"kind": "image"})
    check("job download créé", r.status_code == 200, r.text[:200])

    print("\nTous les tests de fumée sont passés.")


if __name__ == "__main__":
    main()
