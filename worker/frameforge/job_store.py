"""SQLite-backed jobs and durable stage checkpoints."""
from __future__ import annotations

import json
import os
import shutil
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any


class JobStore:
    def __init__(self, root: str | Path | None = None):
        self.root = Path(root or os.environ.get("FRAMEFORGE_DATA_DIR", Path.home() / ".frameforge")).expanduser()
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = self.root / "jobs.sqlite3"
        with self.connect() as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS jobs ("
                "id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, "
                "stage TEXT NOT NULL, progress INTEGER NOT NULL, payload TEXT NOT NULL, "
                "output_path TEXT, error TEXT, created REAL NOT NULL, updated REAL NOT NULL)"
            )
            connection.execute(
                "CREATE TABLE IF NOT EXISTS checkpoints ("
                "job_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, "
                "detail TEXT NOT NULL, updated REAL NOT NULL, PRIMARY KEY(job_id,stage))"
            )
            connection.execute(
                "CREATE TABLE IF NOT EXISTS production_events ("
                "id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, "
                "stage TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, "
                "created REAL NOT NULL)"
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_production_events_job_id_id "
                "ON production_events(job_id,id)"
            )
            connection.execute(
                "CREATE TABLE IF NOT EXISTS story_bibles ("
                "id TEXT PRIMARY KEY, title TEXT NOT NULL, version INTEGER NOT NULL, "
                "payload TEXT NOT NULL, created REAL NOT NULL, updated REAL NOT NULL)"
            )

    def connect(self):
        connection = sqlite3.connect(self.db, timeout=30)
        connection.row_factory = sqlite3.Row
        return connection

    def create(self, title: str, payload: dict[str, Any]) -> dict[str, Any]:
        now = time.time()
        job_id = str(uuid.uuid4())
        with self.connect() as connection:
            connection.execute(
                "INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)",
                (job_id, title, "queued", "queued", 0, json.dumps(payload), None, None, now, now),
            )
        return self.get(job_id)

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self.connect() as connection:
            row = connection.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                return None
            result = dict(row)
            result["payload"] = json.loads(result["payload"])
            result["checkpoints"] = [
                dict(item)
                for item in connection.execute(
                    "SELECT stage,status,detail,updated FROM checkpoints WHERE job_id=? ORDER BY updated",
                    (job_id,),
                ).fetchall()
            ]
            return result

    def list(self) -> list[dict[str, Any]]:
        with self.connect() as connection:
            job_ids = [
                row[0]
                for row in connection.execute(
                    "SELECT id FROM jobs ORDER BY created DESC LIMIT 50"
                ).fetchall()
            ]
        return [self.get(job_id) for job_id in job_ids]

    def list_summaries(self) -> list[dict[str, Any]]:
        """Return lightweight job metadata without loading large saved plans."""
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id,title,status,stage,progress,payload,output_path,error,created,updated "
                "FROM jobs ORDER BY created DESC LIMIT 50"
            ).fetchall()

        summaries: list[dict[str, Any]] = []
        for row in rows:
            payload = json.loads(row["payload"])
            output_path = row["output_path"]
            video_available = bool(
                output_path
                and Path(output_path).is_file()
                and row["status"] == "completed"
            )
            summaries.append({
                "id": row["id"],
                "title": row["title"],
                "status": row["status"],
                "stage": row["stage"],
                "progress": row["progress"],
                "error": row["error"],
                "created": row["created"],
                "updated": row["updated"],
                "topic": payload.get("topic", row["title"]),
                "aspect_ratio": payload.get("aspect_ratio", "16:9"),
                "duration_label": payload.get("duration_label"),
                "source_project_id": payload.get("source_project_id"),
                "video_available": video_available,
            })
        return summaries

    def update(self, job_id: str, **fields: Any) -> None:
        if not fields:
            return
        allowed = {"title", "status", "stage", "progress", "output_path", "error"}
        invalid = set(fields) - allowed
        if invalid:
            raise ValueError("Unsupported job fields: " + ", ".join(sorted(invalid)))
        fields["updated"] = time.time()
        keys = list(fields)
        with self.connect() as connection:
            connection.execute(
                "UPDATE jobs SET " + ", ".join(f"{key}=?" for key in keys) + " WHERE id=?",
                [fields[key] for key in keys] + [job_id],
            )

    def update_payload(self, job_id: str, payload: dict[str, Any]) -> None:
        with self.connect() as connection:
            connection.execute(
                "UPDATE jobs SET payload=?, updated=? WHERE id=?",
                (json.dumps(payload, ensure_ascii=False), time.time(), job_id),
            )

    def checkpoint(self, job_id: str, stage: str, status: str, detail: str = "") -> None:
        with self.connect() as connection:
            now = time.time()
            connection.execute(
                "INSERT INTO checkpoints VALUES (?,?,?,?,?) "
                "ON CONFLICT(job_id,stage) DO UPDATE SET "
                "status=excluded.status,detail=excluded.detail,updated=excluded.updated",
                (job_id, stage, status, detail, now),
            )
            connection.execute(
                "INSERT INTO production_events (job_id,stage,status,detail,created) "
                "VALUES (?,?,?,?,?)",
                (job_id, stage, status, detail[:3000], now),
            )

    def list_events(self, job_id: str, after: int = 0, limit: int = 100) -> list[dict[str, Any]]:
        """Return append-only activity events after a caller's last seen sequence."""
        safe_after = max(0, int(after))
        safe_limit = max(1, min(200, int(limit)))
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id,job_id,stage,status,detail,created "
                "FROM production_events WHERE job_id=? AND id>? ORDER BY id ASC LIMIT ?",
                (job_id, safe_after, safe_limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def reset_for_retry(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Restart a failed production in place, preserving its project/job identity."""
        with self.connect() as connection:
            row = connection.execute("SELECT status FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError("Job not found")
            if row["status"] != "failed":
                raise ValueError("Only failed productions can be retried. Active and completed productions are protected.")
            now = time.time()
            connection.execute(
                "UPDATE jobs SET status='queued',stage='queued',progress=0,payload=?,"
                "output_path=NULL,error=NULL,updated=? WHERE id=?",
                (json.dumps(payload, ensure_ascii=False), now, job_id),
            )
            # Keep the durable checkpoint history and job workspace. The pipeline
            # validates each artifact before reuse; failed/running checkpoints are
            # retried in place and completed outputs remain available.
            connection.execute(
                "UPDATE checkpoints SET status='interrupted',detail='Retry requested; validating saved artifact before reuse.',updated=? "
                "WHERE job_id=? AND status IN ('running','failed')",
                (now, job_id),
            )
            connection.execute(
                "INSERT INTO production_events (job_id,stage,status,detail,created) VALUES (?,?,?,?,?)",
                (job_id, "retry", "queued", "Retry queued; preserving prior checkpoints and artifacts for validated resume.", now),
            )
        return self.get(job_id)

    def cleanup_old_finished_jobs(self) -> dict[str, Any]:
        """Keep the newest finished/failed production and remove older finished activity."""
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id FROM jobs WHERE status IN ('completed','failed') ORDER BY updated DESC,id DESC"
            ).fetchall()
        job_ids = [str(row["id"]) for row in rows]
        removed = []
        deleted_project_ids = []
        for job_id in job_ids[1:]:
            try:
                job = self.get(job_id)
                payload = job.get("payload") if job else {}
                project_id = payload.get("source_project_id") if isinstance(payload, dict) else None
                self.delete_job(job_id)
                removed.append(job_id)
                if project_id:
                    deleted_project_ids.append(str(project_id))
            except (KeyError, ValueError):
                continue
        return {
            "kept_job_id": job_ids[0] if job_ids else None,
            "deleted_job_ids": removed,
            "deleted_project_ids": deleted_project_ids,
            "deleted_count": len(removed),
        }

    def delete_job(self, job_id: str) -> dict[str, int]:
        """Delete a finished job and its private artifacts, never shared cache files."""
        with self.connect() as connection:
            row = connection.execute(
                "SELECT status,payload FROM jobs WHERE id=?", (job_id,)
            ).fetchone()
            if row is None:
                raise KeyError("Job not found")
            if row["status"] not in {"completed", "failed"}:
                raise ValueError("Only completed or failed productions can be deleted. Active jobs are protected.")

            payload = json.loads(row["payload"])
            story_bible_id = payload.get("story_bible_id") if isinstance(payload, dict) else None
            connection.execute("DELETE FROM checkpoints WHERE job_id=?", (job_id,))
            connection.execute("DELETE FROM production_events WHERE job_id=?", (job_id,))
            connection.execute("DELETE FROM jobs WHERE id=?", (job_id,))

            # Story bibles may be shared by continuing productions. Delete only
            # when no remaining job references this exact bible ID.
            if story_bible_id:
                still_referenced = False
                for other in connection.execute("SELECT payload FROM jobs").fetchall():
                    try:
                        other_payload = json.loads(other["payload"])
                    except (TypeError, json.JSONDecodeError):
                        continue
                    if isinstance(other_payload, dict) and other_payload.get("story_bible_id") == story_bible_id:
                        still_referenced = True
                        break
                if not still_referenced:
                    connection.execute("DELETE FROM story_bibles WHERE id=?", (story_bible_id,))

        jobs_root = (self.root / "jobs").resolve()
        job_dir = (jobs_root / job_id).resolve()
        deleted_files = 0
        deleted_bytes = 0
        if job_dir.parent == jobs_root and job_dir.is_dir():
            for item in job_dir.rglob("*"):
                if item.is_file() and not item.is_symlink():
                    try:
                        deleted_files += 1
                        deleted_bytes += item.stat().st_size
                    except OSError:
                        pass
            shutil.rmtree(job_dir)
        return {"deleted_files": deleted_files, "deleted_bytes": deleted_bytes}

    def save_story_bible(
        self,
        story_bible_id: str | None,
        title: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        """Create or version a persistent production bible for a continuing film."""
        now = time.time()
        bible_id = story_bible_id or str(uuid.uuid4())
        with self.connect() as connection:
            existing = connection.execute("SELECT version,created FROM story_bibles WHERE id=?", (bible_id,)).fetchone()
            version = int(existing['version']) + 1 if existing else 1
            created = float(existing['created']) if existing else now
            connection.execute(
                "INSERT INTO story_bibles (id,title,version,payload,created,updated) "
                "VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET "
                "title=excluded.title,version=excluded.version,payload=excluded.payload,updated=excluded.updated",
                (bible_id, title[:160], version, json.dumps(payload, ensure_ascii=False), created, now),
            )
        return self.get_story_bible(bible_id)

    def get_story_bible(self, story_bible_id: str) -> dict[str, Any] | None:
        with self.connect() as connection:
            row = connection.execute(
                "SELECT * FROM story_bibles WHERE id=?", (story_bible_id,)
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["payload"] = json.loads(result["payload"])
            return result

    def list_story_bibles(self) -> list[dict[str, Any]]:
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id,title,version,payload,created,updated FROM story_bibles ORDER BY updated DESC LIMIT 100"
            ).fetchall()
        output: list[dict[str, Any]] = []
        for row in rows:
            payload = json.loads(row["payload"])
            characters = payload.get("characters", []) if isinstance(payload, dict) else []
            state = payload.get("current_state", {}) if isinstance(payload, dict) else {}
            output.append({
                "id": row["id"],
                "title": row["title"],
                "version": row["version"],
                "created": row["created"],
                "updated": row["updated"],
                "characters": [{"id": item.get("id"), "name": item.get("name")} for item in characters if isinstance(item, dict)],
                "current_location": state.get("location") if isinstance(state, dict) else None,
                "next_scene": state.get("next_scene") if isinstance(state, dict) else None,
            })
        return output
