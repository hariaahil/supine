"""Persistent, content-addressed local asset cache for FrameForge.

Assets are stored on the worker PC, not in browser localStorage. A stable
request key lets later productions reuse the exact same generated asset.
Only Python's standard library is required.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Any


def _canonical_json(value: dict[str, Any]) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _safe_kind(kind: str) -> str:
    if not re.fullmatch(r"[a-z0-9_-]+", kind):
        raise ValueError("Asset kind must contain only lowercase letters, numbers, _ or -")
    return kind


def _safe_extension(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    return suffix if re.fullmatch(r"\.[a-z0-9]{1,10}", suffix) else ".asset"


class AssetCache:
    """Disk-backed cache keyed by asset type + generation specification."""

    def __init__(self, root: str | Path | None = None) -> None:
        configured = root or os.environ.get("FRAMEFORGE_DATA_DIR")
        self.root = Path(configured).expanduser() if configured else Path.home() / ".frameforge"
        self.asset_root = self.root / "assets"
        self.asset_root.mkdir(parents=True, exist_ok=True)
        self.db_path = self.root / "asset-cache.sqlite3"
        self._initialise()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.db_path, timeout=30)
        db.row_factory = sqlite3.Row
        return db

    def _initialise(self) -> None:
        with self._connect() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS assets (
                    cache_key TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    relative_path TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    metadata_json TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    last_accessed REAL NOT NULL,
                    hit_count INTEGER NOT NULL DEFAULT 0
                )
            """)
            db.execute("CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind)")

    @staticmethod
    def make_key(kind: str, spec: dict[str, Any]) -> str:
        kind = _safe_kind(kind)
        payload = _canonical_json({"kind": kind, "spec": spec}).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    @staticmethod
    def _file_hash(path: Path) -> str:
        digest = hashlib.sha256()
        with path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()

    def get(self, kind: str, spec: dict[str, Any]) -> Path | None:
        key = self.make_key(kind, spec)
        with self._connect() as db:
            row = db.execute("SELECT * FROM assets WHERE cache_key = ?", (key,)).fetchone()
            if row is None:
                return None
            path = self.root / row["relative_path"]
            if not path.is_file() or self._file_hash(path) != row["sha256"]:
                db.execute("DELETE FROM assets WHERE cache_key = ?", (key,))
                return None
            db.execute(
                "UPDATE assets SET last_accessed = ?, hit_count = hit_count + 1 WHERE cache_key = ?",
                (time.time(), key),
            )
            return path

    def put(
        self,
        kind: str,
        spec: dict[str, Any],
        source: str | Path,
        metadata: dict[str, Any] | None = None,
    ) -> Path:
        kind = _safe_kind(kind)
        source_path = Path(source).expanduser().resolve(strict=True)
        if not source_path.is_file():
            raise ValueError("Asset source must be a file")
        key = self.make_key(kind, spec)
        extension = _safe_extension(source_path.name)
        destination = self.asset_root / kind / key[:2] / f"{key}{extension}"
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source_path != destination:
            fd, temporary_name = tempfile.mkstemp(prefix=".asset-", dir=destination.parent)
            os.close(fd)
            temporary = Path(temporary_name)
            try:
                shutil.copyfile(source_path, temporary)
                os.replace(temporary, destination)
            finally:
                temporary.unlink(missing_ok=True)
        checksum = self._file_hash(destination)
        now = time.time()
        relative = destination.relative_to(self.root).as_posix()
        with self._connect() as db:
            db.execute(
                """INSERT INTO assets
                   (cache_key, kind, relative_path, sha256, size_bytes, metadata_json,
                    created_at, last_accessed, hit_count)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
                   ON CONFLICT(cache_key) DO UPDATE SET
                     relative_path=excluded.relative_path,
                     sha256=excluded.sha256,
                     size_bytes=excluded.size_bytes,
                     metadata_json=excluded.metadata_json,
                     last_accessed=excluded.last_accessed""",
                (key, kind, relative, checksum, destination.stat().st_size,
                 _canonical_json(metadata or {}), now, now),
            )
        return destination

    def stats(self) -> dict[str, int]:
        with self._connect() as db:
            row = db.execute(
                "SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes, "
                "COALESCE(SUM(hit_count), 0) AS hits FROM assets"
            ).fetchone()
        return {"assets": int(row["count"]), "bytes": int(row["bytes"]), "cache_hits": int(row["hits"])}
