"""SQLite-backed jobs and durable stage checkpoints."""
from __future__ import annotations

import json
import os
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
                "SELECT id,title,status,stage,progress,payload,output_path,error,created "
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
                "topic": payload.get("topic", row["title"]),
                "aspect_ratio": payload.get("aspect_ratio", "16:9"),
                "duration_label": payload.get("duration_label"),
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
            connection.execute(
                "INSERT INTO checkpoints VALUES (?,?,?,?,?) "
                "ON CONFLICT(job_id,stage) DO UPDATE SET "
                "status=excluded.status,detail=excluded.detail,updated=excluded.updated",
                (job_id, stage, status, detail, time.time()),
            )
