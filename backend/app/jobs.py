"""Jobs asynchrones : téléchargement des pièces jointes et suppression de messages."""
from __future__ import annotations

import json
import random
import re
import shutil
import threading
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from . import store
from .config import DISCORD_API, DOWNLOAD_DIR

UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/131.0.0.0 Safari/537.36")


def _api_id(value: Any) -> str:
    """ID exploitable par l'API Discord.

    Les IDs stockés depuis le pack sont préfixés par ``c`` (ex.
    ``c1287922807405019226``) pour éviter les collisions de dossiers. L'API
    Discord n'accepte que la valeur numérique : ``c1287…`` renvoie
    ``400 NUMBER_TYPE_COERCE``.
    """
    text = str(value or "").strip()
    if len(text) > 1 and text[0] in ("c", "g") and text[1:].isdigit():
        return text[1:]
    return text


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class JobManager:
    def __init__(self) -> None:
        self._jobs: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    def _new(self, kind: str, token: str | None = None) -> dict:
        job = {
            "id": uuid.uuid4().hex[:12],
            "kind": kind,
            "status": "running",
            "created_at": _now(),
            "finished_at": None,
            "progress": {"done": 0, "total": 0, "failed": 0, "skipped": 0},
            "logs": [],
            "result": {},
            "cancel": threading.Event(),
            "token": token,
            "file_path": None,
        }
        with self._lock:
            self._jobs[job["id"]] = job
        return job

    def log(self, job: dict, level: str, text: str) -> None:
        token = job.get("token")
        if token:
            text = text.replace(token, "[REDACTED]")
        text = text[:3000]
        with self._lock:
            job["logs"].append({"ts": _now(), "level": level, "text": text})
            if len(job["logs"]) > 500:
                del job["logs"][:-500]
        print(f"[job:{job['id']}] {level}: {text}", flush=True)

    def set_total(self, job: dict, total: int) -> None:
        job["progress"]["total"] = total

    def bump(self, job: dict, key: str, amount: int = 1) -> None:
        job["progress"][key] += amount

    def is_cancelled(self, job: dict) -> bool:
        return job["cancel"].is_set()

    def sleep(self, job: dict, seconds: float) -> None:
        if seconds <= 0:
            return
        job["cancel"].wait(min(seconds, 3600))

    def finish(self, job: dict, status: str = "done", note: str | None = None) -> None:
        job["status"] = status
        job["finished_at"] = _now()
        if note:
            job["result"]["note"] = note
        self.log(job, "success" if status == "done" else "warn",
                 f"Job terminé ({status}).")

    def get(self, job_id: str) -> dict | None:
        job = self._jobs.get(job_id)
        if not job:
            return None
        return {
            "id": job["id"], "kind": job["kind"], "status": job["status"],
            "created_at": job["created_at"], "finished_at": job["finished_at"],
            "progress": dict(job["progress"]), "logs": list(job["logs"]),
            "result": dict(job["result"]),
        }

    def file_path(self, job_id: str) -> Path | None:
        job = self._jobs.get(job_id)
        if not job or not job.get("file_path"):
            return None
        return Path(job["file_path"])

    def stop(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if not job:
            return False
        job["cancel"].set()
        if job["status"] == "running":
            self.log(job, "warn", "Arrêt demandé par l'utilisateur.")
        return True

    # ------------------------------------------------------------------
    # Téléchargement des pièces jointes
    # ------------------------------------------------------------------
    def create_download(self, *, attachment_ids: list[str] | None,
                        channel_id: str | None, kind: str, q: str) -> str:
        job = self._new("download")
        thread = threading.Thread(
            target=self._run_download,
            args=(job, attachment_ids, channel_id, kind, q),
            daemon=True,
        )
        thread.start()
        return job["id"]

    def _run_download(self, job: dict, attachment_ids: list[str] | None,
                      channel_id: str | None, kind: str, q: str) -> None:
        try:
            items = store.attachments_for_filters(attachment_ids, channel_id, kind, q)
            self.set_total(job, len(items))
            self.log(job, "info", f"{len(items)} pièce(s) jointe(s) à télécharger.")
            if not items:
                self.finish(job, "done", "Aucune pièce jointe à télécharger.")
                return

            workdir = DOWNLOAD_DIR / job["id"]
            workdir.mkdir(parents=True, exist_ok=True)
            headers = {"User-Agent": UA}
            saved: list[tuple[Path, str]] = []
            with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30, connect=10),
                              headers=headers) as client:
                with ThreadPoolExecutor(max_workers=8) as pool:
                    futures = {
                        pool.submit(self._fetch_one, job, client, workdir, idx, att): att
                        for idx, att in enumerate(items)
                    }
                    for future in as_completed(futures):
                        att = futures[future]
                        if self.is_cancelled(job):
                            break
                        try:
                            result = future.result()
                        except Exception as exc:  # noqa: BLE001
                            result = (None, str(exc))
                        if result[0]:
                            saved.append((result[0], att["filename"]))
                            self.bump(job, "done")
                        else:
                            self.bump(job, "failed")
                            self.log(job, "warn",
                                     f"Échec {att['filename']}: {result[1]} "
                                     "(lien CDN peut-être expiré)")

            if self.is_cancelled(job):
                self.finish(job, "stopped")
                return

            out = DOWNLOAD_DIR / f"{job['id']}.zip"
            with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED, allowZip64=True) as zf:
                for idx, (path, original) in enumerate(sorted(saved)):
                    zf.write(path, arcname=f"{idx:04d}_{original}")
            job["file_path"] = str(out)
            job["result"]["filename"] = out.name
            shutil.rmtree(workdir, ignore_errors=True)
            self.log(job, "info", f"Archive créée: {out.name} ({len(saved)} fichier(s)).")
            self.finish(job)
        except Exception as exc:  # noqa: BLE001
            self.log(job, "error", f"Erreur fatale: {exc}")
            self.finish(job, "error")

    def _fetch_one(self, job: dict, client: httpx.Client, workdir: Path,
                   idx: int, att: dict) -> tuple[Path | None, str]:
        if self.is_cancelled(job):
            return None, "annulé"
        url = att.get("url") or ""
        if not url:
            return None, "URL absente"
        filename = re.sub(r"[^A-Za-z0-9._-]+", "_", att.get("filename") or "file")[:100]
        target = workdir / f"{idx:05d}_{filename}"
        try:
            with client.stream("GET", url) as resp:
                if resp.status_code != 200:
                    return None, f"HTTP {resp.status_code}"
                with target.open("wb") as fh:
                    for chunk in resp.iter_bytes(65536):
                        if self.is_cancelled(job):
                            return None, "annulé"
                        fh.write(chunk)
            return target, ""
        except Exception as exc:  # noqa: BLE001
            return None, str(exc)

    # ------------------------------------------------------------------
    # Suppression de messages
    # ------------------------------------------------------------------
    def create_delete(self, *, body: dict, token: str) -> str:
        job = self._new("delete", token=token)
        thread = threading.Thread(target=self._run_delete, args=(job, body), daemon=True)
        thread.start()
        return job["id"]

    def _client(self) -> httpx.Client:
        return httpx.Client(
            follow_redirects=True, timeout=httpx.Timeout(30, connect=10),
            headers={
                "User-Agent": UA,
                "Accept": "*/*",
                "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",
                "Origin": "https://discord.com",
                "Referer": "https://discord.com/channels/@me",
                "Content-Type": "application/json",
            },
        )

    def _preflight(self, job: dict, client: httpx.Client, account: dict) -> bool:
        """Vérifie à qui appartient le token avant de supprimer quoi que ce soit."""
        try:
            resp = client.get(f"{DISCORD_API}/users/@me",
                              headers={"Authorization": job["token"]})
        except Exception as exc:  # noqa: BLE001
            self.log(job, "warn", f"Vérification du token impossible: {exc}")
            return True
        if resp.status_code == 401:
            self.log(job, "error", "Token Discord invalide ou expiré (401).")
            self.finish(job, "error", "Token invalide : impossible de supprimer.")
            return False
        if not resp.is_success:
            self.log(job, "warn",
                     f"Vérification du token: HTTP {resp.status_code} {resp.text[:160]}")
            return True
        try:
            me = resp.json()
        except ValueError:
            return True
        username = str(me.get("username") or "?")
        discriminator = str(me.get("discriminator") or "0")
        handle = username if discriminator in ("", "0") else f"{username}#{discriminator}"
        self.log(job, "info", f"Compte connecté: {handle} (id {me.get('id') or '?'})")
        if me.get("bot"):
            self.log(job, "warn",
                     "Le token appartient à un BOT : les MP et groupes ne sont pas accessibles "
                     "à un bot, leur suppression échouera avec « Missing Access » (50001).")
        pack_id = str(account.get("id") or "")
        token_id = str(me.get("id") or "")
        if pack_id and token_id and pack_id != token_id:
            self.log(job, "warn",
                     f"Le token appartient au compte {token_id}, pas au compte du pack "
                     f"({pack_id}). Les messages du pack risquent de ne pas être supprimables "
                     "(et les MP/groupes seront inaccessibles).")
        return True

    @staticmethod
    def _matches(msg: dict, filters: dict) -> bool:
        content = msg.get("content") or ""
        q = filters.get("q")
        if q and q.lower() not in content.lower():
            return False
        regex = filters.get("regex")
        if regex:
            try:
                if not re.search(regex, content, re.IGNORECASE):
                    return False
            except re.error:
                pass
        ts = msg.get("timestamp") or msg.get("ts") or ""
        frm = store._normalize_date(filters.get("from"))
        if frm and ts and ts < frm:
            return False
        to = store._normalize_date(filters.get("to"), end=True)
        if to and ts and ts > to:
            return False
        mid = str(msg.get("id") or "")
        if filters.get("min_id") and mid < str(filters["min_id"]):
            return False
        if filters.get("max_id") and mid > str(filters["max_id"]):
            return False
        has = filters.get("has") or "all"
        if has == "file" and not msg.get("attachments"):
            return False
        if has == "image" and not any(
            (a.get("content_type") or "").startswith("image/") or
            str(a.get("filename", "")).lower().endswith(
                (".png", ".jpg", ".jpeg", ".gif", ".webp"))
            for a in (msg.get("attachments") or [])
        ):
            return False
        if has == "link" and "http" not in content.lower():
            return False
        if msg.get("pinned") and not filters.get("include_pinned", False):
            return False
        return True

    def _delete_one(self, job: dict, client: httpx.Client, channel_id: str,
                    message_id: str, delay_ms: int, max_attempts: int) -> str:
        url = f"{DISCORD_API}/channels/{channel_id}/messages/{message_id}"
        for attempt in range(1, max(1, max_attempts) + 1):
            if self.is_cancelled(job):
                return "CANCEL"
            try:
                resp = client.delete(url, headers={"Authorization": job["token"]})
            except Exception as exc:  # noqa: BLE001
                self.log(job, "error", f"Erreur réseau sur {message_id}: {exc}")
                return "FAIL"
            if resp.status_code in (200, 204):
                return "OK"
            if resp.status_code == 429:
                try:
                    payload = resp.json()
                    # Discord renvoie retry_after en secondes (float).
                    wait_s = min(300.0, max(0.1, float(payload.get("retry_after", 1))))
                except (ValueError, TypeError):
                    wait_s = 2.0
                self.log(job, "warn", f"Rate limit, pause {wait_s:.2f}s (tentative {attempt}).")
                self.sleep(job, wait_s)
                continue
            if resp.status_code == 404:
                self.log(job, "info",
                         f"Message {message_id} déjà absent (404), ignoré.")
                return "SKIP"
            if resp.status_code == 401:
                self.log(job, "error", "Token invalide ou expiré (401).")
                return "AUTH"
            if resp.status_code == 403:
                try:
                    payload = resp.json()
                except ValueError:
                    payload = {}
                code = payload.get("code")
                detail = payload.get("message") or resp.text[:160]
                self.log(job, "warn",
                         f"403 sur le salon {channel_id} / message {message_id} "
                         f"(code {code}): {detail}")
                if code == 50083:  # thread archivé
                    return "SKIP"
                if code == 50003:  # action impossible sur un MP côté API
                    self.log(job, "warn",
                             "Discord refuse cette action sur un MP/groupe (50003). "
                             "Vérifie que le token est bien celui d'un compte utilisateur "
                             "membre de la conversation.")
                elif code == 50001:
                    self.log(job, "warn",
                             "Missing Access (50001) : ce compte n'a plus accès à la "
                             "conversation (MP/groupe quitté ou supprimé), ou le token "
                             "n'est pas celui du compte du pack.")
                return "FORBIDDEN"
            try:
                payload = resp.json()
            except ValueError:
                payload = {}
            if resp.status_code == 400 and payload.get("code") == 50083:
                return "SKIP"
            self.log(job, "error",
                     f"DELETE {message_id}: HTTP {resp.status_code} {json.dumps(payload)[:200]}")
            return "FAIL"
        return "FAIL"

    def _apply_delete_result(self, job: dict, result: str) -> bool:
        """Retourne False s'il faut arrêter le job."""
        if result == "OK":
            self.bump(job, "done")
        elif result == "SKIP":
            self.bump(job, "skipped")
        elif result == "FAIL":
            self.bump(job, "failed")
        elif result == "FORBIDDEN":
            self.bump(job, "failed")
        elif result == "AUTH":
            self.log(job, "error",
                     "Token invalide ou permissions insuffisantes (401/403). Arrêt.")
            self.finish(job, "error", "Token invalide ou permission refusée.")
            return False
        elif result == "CANCEL":
            self.finish(job, "stopped")
            return False
        return True

    def _run_delete(self, job: dict, body: dict) -> None:
        try:
            mode = body.get("mode") or "archive"
            filters = body.get("filters") or {}
            account = store.get_meta("account") or {}
            author_id = body.get("author_id") or account.get("id") or None
            delay_ms = max(50, int(body.get("delete_delay_ms") or 1000))
            search_delay_ms = max(100, int(body.get("search_delay_ms") or 30000))
            max_attempts = max(1, int(body.get("max_attempts") or 2))
            channel_ids = body.get("channel_ids") or None
            jitter = bool(body.get("jitter", True))
            pause_every = max(0, int(body.get("pause_every") or 0))
            pause_ms = max(0, int(body.get("pause_ms") or 5000))

            self.log(job, "info",
                     f"Mode: {mode} | cibles: {len(channel_ids) if channel_ids else 'toutes'} | "
                     f"auteur: {author_id or 'compte du pack'} | délai: {delay_ms}ms")

            with self._client() as client:
                if not body.get("dry_run", True):
                    if not self._preflight(job, client, account):
                        return
                if mode == "scan":
                    self._run_scan(job, client, body, filters, author_id,
                                   channel_ids, delay_ms, search_delay_ms, max_attempts,
                                   jitter, pause_every, pause_ms)
                else:
                    self._run_archive(job, client, body, filters, author_id,
                                      channel_ids, delay_ms, max_attempts,
                                      jitter, pause_every, pause_ms)
        except Exception as exc:  # noqa: BLE001
            self.log(job, "error", f"Erreur fatale: {exc}")
            self.finish(job, "error")

    def _run_archive(self, job: dict, client: httpx.Client, body: dict, filters: dict,
                     author_id: str | None, channel_ids: list[str] | None,
                     delay_ms: int, max_attempts: int, jitter: bool = True,
                     pause_every: int = 0, pause_ms: int = 5000) -> None:
        messages = store.messages_for_delete(
            channel_ids, body.get("message_ids"), filters, author_id)
        self.set_total(job, len(messages))
        self.log(job, "info", f"{len(messages)} message(s) ciblé(s) depuis l'archive.")
        if len(messages) > 500:
            self.log(job, "warn",
                     f"{len(messages)} messages ciblés : risque accru de rate-limit / suspension. "
                     "Envisagez des lots plus petits et des délais plus longs.")

        if body.get("dry_run", True):
            for msg in messages[:25]:
                preview = " ".join((msg.get("content") or "").split())[:120] or "[média]"
                self.log(job, "info", f"[aperçu] {msg['timestamp'][:10]} "
                                      f"{msg.get('channel_name') or msg['channel_id']} "
                                      f"{msg['id']}: {preview}")
            if len(messages) > 25:
                self.log(job, "info", f"... et {len(messages) - 25} autre(s).")
            self.bump(job, "done", len(messages))
            self.finish(job, "done", f"Dry-run: {len(messages)} message(s) seraient supprimés. "
                                     "Aucune requête de suppression envoyée.")
            return

        blocked: set[str] = set()
        processed_channels: set[str] = set()
        for idx, msg in enumerate(messages):
            if self.is_cancelled(job):
                self.finish(job, "stopped")
                return
            cid = _api_id(msg["channel_id"])
            if cid in blocked:
                self.bump(job, "skipped")
                continue
            result = self._delete_one(job, client, cid, msg["id"], delay_ms, max_attempts)
            if result in ("OK", "SKIP"):
                processed_channels.add(msg["channel_id"])
            if result == "FORBIDDEN":
                blocked.add(cid)
                self.log(job, "warn", f"Salon {cid} inaccessible, messages ignorés.")
                self.bump(job, "failed")
            elif not self._apply_delete_result(job, result):
                return
            if idx % 25 == 0:
                self.log(job, "debug",
                         f"Progression: {job['progress']['done']}/{job['progress']['total']} "
                         f"(échecs {job['progress']['failed']}, ignorés {job['progress']['skipped']})")
            extra = random.uniform(0, delay_ms * 0.35) / 1000 if jitter else 0
            self.sleep(job, delay_ms / 1000 + extra)
            if pause_every and (idx + 1) % pause_every == 0:
                self.log(job, "info",
                         f"Pause de {pause_ms} ms après {idx + 1} suppressions (mode prudent).")
                self.sleep(job, pause_ms / 1000)
        if not body.get("dry_run", True) and job["progress"]["failed"] == 0:
            store.mark_processed(list(processed_channels))
        summary = (f"{job['progress']['done']} supprimé(s), "
                   f"{job['progress']['failed']} échec(s), "
                   f"{job['progress']['skipped']} ignoré(s).")
        if job['progress']['done'] == 0 and job['progress']['failed']:
            summary += (" Aucun message supprimé : lis les erreurs ci-dessus "
                        "(accès au groupe/MP, token ou compte différent).")
        self.finish(job, "done", summary)

    def _run_scan(self, job: dict, client: httpx.Client, body: dict, filters: dict,
                  author_id: str | None, channel_ids: list[str] | None,
                  delay_ms: int, search_delay_ms: int, max_attempts: int,
                  jitter: bool = True, pause_every: int = 0,
                  pause_ms: int = 5000) -> None:
        if not channel_ids:
            convs = store.list_conversations(limit=500)["items"]
            channel_ids = [c["id"] for c in convs]
        channel_ids = [_api_id(c) for c in channel_ids]
        self.set_total(job, 0)
        self.log(job, "info", f"Scan API de {len(channel_ids)} conversation(s).")

        for cid in channel_ids:
            if self.is_cancelled(job):
                self.finish(job, "stopped")
                return
            self.log(job, "info", f"Scan du salon {cid}…")
            before = None
            search_delay = search_delay_ms
            seen_ids: set[str] = set()
            while not self.is_cancelled(job):
                params: list[tuple[str, str]] = [("limit", "50")]
                if before:
                    params.append(("before", before))
                try:
                    resp = client.get(f"{DISCORD_API}/channels/{cid}/messages",
                                      params=params,
                                      headers={"Authorization": job["token"]})
                except Exception as exc:  # noqa: BLE001
                    self.log(job, "error", f"Erreur réseau sur {cid}: {exc}")
                    break

                if resp.status_code == 429:
                    try:
                        wait_s = float(resp.json().get("retry_after", 1))
                    except ValueError:
                        wait_s = 2.0
                    self.log(job, "warn", f"Rate limit, pause {wait_s * 2:.1f}s.")
                    self.sleep(job, wait_s * 2)
                    continue
                if resp.status_code in (401, 403):
                    self.log(job, "error", f"Accès refusé sur {cid}: HTTP {resp.status_code}.")
                    self.finish(job, "error", "Token invalide ou permission refusée.")
                    return
                if not resp.is_success:
                    self.log(job, "error", f"HTTP {resp.status_code} sur {cid}: {resp.text[:200]}")
                    break

                try:
                    page = resp.json()
                except ValueError:
                    break
                if not isinstance(page, list) or not page:
                    self.log(job, "info", f"Fin des messages pour {cid}.")
                    break

                # Filtrage côté client
                to_delete = []
                for msg in page:
                    if not isinstance(msg, dict) or not msg.get("id"):
                        continue
                    if str(msg.get("author", {}).get("id") or msg.get("author_id") or "") != str(
                        author_id or ""
                    ) and author_id:
                        continue
                    mtype = msg.get("type", 0)
                    deletable = mtype == 0 or 6 <= mtype <= 21
                    if not deletable:
                        continue
                    if msg.get("pinned") and not filters.get("include_pinned"):
                        continue
                    if not self._matches(msg, filters):
                        continue
                    to_delete.append(msg)

                for idx, msg in enumerate(to_delete):
                    if self.is_cancelled(job):
                        self.finish(job, "stopped")
                        return
                    result = self._delete_one(job, client,
                                              _api_id(msg.get("channel_id") or cid),
                                              str(msg["id"]), delay_ms, max_attempts)
                    if not self._apply_delete_result(job, result):
                        return
                    extra = random.uniform(0, delay_ms * 0.35) / 1000 if jitter else 0
                    self.sleep(job, delay_ms / 1000 + extra)
                    if pause_every and (idx + 1) % pause_every == 0:
                        self.log(job, "info",
                                 f"Pause de {pause_ms} ms après {idx + 1} suppressions (mode prudent).")
                        self.sleep(job, pause_ms / 1000)

                if not to_delete:
                    self.log(job, "debug", f"Aucun message ciblé sur cette page ({len(page)} message(s)).")

                # Pagination : on continue tant qu'on n'a pas dépassé la date 'from'
                oldest_ts = min((m.get("timestamp") or "" for m in page), default="")
                frm = store._normalize_date(filters.get("from"))
                if frm and oldest_ts and oldest_ts < frm:
                    self.log(job, "info", f"Date limite atteinte pour {cid}.")
                    break
                before = page[-1].get("id")
                seen_ids.update(m.get("id") for m in page if m.get("id"))
                self.sleep(job, search_delay / 1000)

        summary = (f"{job['progress']['done']} supprimé(s), "
                   f"{job['progress']['failed']} échec(s), "
                   f"{job['progress']['skipped']} ignoré(s).")
        if job['progress']['done'] == 0 and job['progress']['failed']:
            summary += (" Aucun message supprimé : lis les erreurs ci-dessus "
                        "(accès au groupe/MP, token ou compte différent).")
        if job["progress"]["done"] > 0 and job["progress"]["failed"] == 0:
            store.mark_processed([_api_id(c) for c in (channel_ids or [])])
        self.finish(job, "done", summary)


manager = JobManager()
