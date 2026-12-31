"""Safe, local-disk asset library exposed only through the authenticated desktop worker."""
from __future__ import annotations

import json
import os
import re
import shutil
import uuid
from pathlib import Path, PurePosixPath
from typing import Any

DEFAULT_FOLDERS = (
    "projects",
    "assets/models",
    "assets/images",
    "assets/videos",
    "assets/audio",
    "renders",
    "cache",
    "backups",
)
MAX_UPLOAD_BYTES = 512 * 1024 * 1024
_SAFE_NAME = re.compile(r'^[^<>:"|?*/\\]+$')


def _safe_name(value: str) -> bool:
    return (
        bool(value)
        and value not in (".", "..")
        and not any(ord(char) < 32 for char in value)
        and not value.endswith((".", " "))
        and value.split(".", 1)[0].upper() not in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
        and bool(_SAFE_NAME.fullmatch(value))
    )


class LocalLibrary:
    def __init__(self, data_root: str | Path):
        self.data_root = Path(data_root).expanduser().resolve()
        self.config_path = self.data_root / "local-library.json"
        self.root = self._load_root()
        self._initialise()

    def _load_root(self) -> Path:
        if self.config_path.is_file():
            try:
                configured = json.loads(self.config_path.read_text(encoding="utf-8")).get("root")
                if isinstance(configured, str) and configured.strip():
                    candidate = Path(configured).expanduser().resolve()
                    if (
                        candidate != self.data_root
                        and self.data_root not in candidate.parents
                        and candidate not in self.data_root.parents
                    ):
                        return candidate
            except (OSError, ValueError, TypeError):
                pass
        return (self.data_root / "library").resolve()

    def _initialise(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        for folder in DEFAULT_FOLDERS:
            (self.root / folder).mkdir(parents=True, exist_ok=True)

    def set_root(self, path: str) -> dict[str, Any]:
        if path.startswith(("\\\\", "//")):
            raise ValueError("Network share paths are not supported; choose a local drive folder.")
        candidate = Path(path).expanduser()
        if not candidate.is_absolute():
            raise ValueError("Storage location must be an absolute local folder path.")
        resolved = candidate.resolve()
        if (
            resolved == self.data_root
            or resolved in self.data_root.parents
            or (self.data_root in resolved.parents and resolved != self.root)
        ):
            raise ValueError("Choose a library folder outside the FrameForge system-data folder.")
        resolved.mkdir(parents=True, exist_ok=True)
        self.root = resolved
        self._initialise()
        temporary = self.config_path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"root": str(resolved)}, indent=2), encoding="utf-8")
        os.replace(temporary, self.config_path)
        return self.stats()

    def _relative(self, value: str) -> PurePosixPath:
        raw = (value or "").replace("\\", "/")
        if raw.startswith("/") or raw.startswith("\\") or re.match(r"^[A-Za-z]:", raw):
            raise ValueError("Absolute paths are not allowed in the local library.")
        path = PurePosixPath(raw)
        if any(part in ("", ".", "..") for part in path.parts):
            if raw not in ("", "."):
                raise ValueError("Invalid library path.")
        if any(not _safe_name(part) for part in path.parts):
            raise ValueError("Library path contains an invalid name.")
        return path

    def resolve(self, relative: str, *, allow_root: bool = False) -> Path:
        rel = self._relative(relative)
        if not rel.parts and not allow_root:
            raise ValueError("A file or folder path is required.")
        target = self.root
        for part in rel.parts:
            target = target / part
            if target.is_symlink():
                raise ValueError("Symbolic links are not managed by the local asset library.")
        resolved = target.resolve()
        if resolved != self.root and self.root not in resolved.parents:
            raise ValueError("Path escapes the selected local library.")
        return resolved

    def list_folder(self, folder: str = "") -> dict[str, Any]:
        directory = self.resolve(folder, allow_root=True)
        if not directory.exists() or not directory.is_dir():
            raise FileNotFoundError("Folder not found.")
        entries = []
        for item in sorted(directory.iterdir(), key=lambda p: (not p.is_dir(), p.name.casefold())):
            if item.is_symlink():
                continue
            stat = item.stat()
            entries.append({
                "name": item.name,
                "path": item.relative_to(self.root).as_posix(),
                "kind": "folder" if item.is_dir() else "file",
                "size_bytes": 0 if item.is_dir() else stat.st_size,
                "modified": stat.st_mtime,
                "extension": "" if item.is_dir() else item.suffix.lower(),
            })
        return {"root": str(self.root), "folder": folder, "entries": entries, **self.stats()}

    def mkdir(self, relative: str) -> dict[str, Any]:
        target = self.resolve(relative)
        target.mkdir(parents=True, exist_ok=False)
        return {"path": target.relative_to(self.root).as_posix(), "created": True}

    async def save_upload_stream(self, folder: str, filename: str, stream) -> dict[str, Any]:
        if not _safe_name(filename):
            raise ValueError("Invalid upload filename.")
        directory = self.resolve(folder, allow_root=True)
        directory.mkdir(parents=True, exist_ok=True)
        target = self.resolve((PurePosixPath(folder) / filename).as_posix())
        temporary = target.with_name(f".{target.name}.{uuid.uuid4().hex}.upload")
        total = 0
        try:
            with temporary.open("xb") as output:
                async for chunk in stream:
                    total += len(chunk)
                    if total > MAX_UPLOAD_BYTES:
                        raise ValueError("Upload exceeds the 512 MB per-file limit.")
                    output.write(chunk)
            if total == 0:
                raise ValueError("The selected file is empty.")
            descriptor = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            try:
                with os.fdopen(descriptor, "wb") as destination, temporary.open("rb") as source:
                    shutil.copyfileobj(source, destination)
            except Exception:
                target.unlink(missing_ok=True)
                raise
        finally:
            temporary.unlink(missing_ok=True)
        return {"path": target.relative_to(self.root).as_posix(), "size_bytes": total}

    def rename(self, relative: str, new_name: str) -> dict[str, Any]:
        source = self.resolve(relative)
        if not source.exists() or source.is_symlink():
            raise FileNotFoundError("Asset not found.")
        if not _safe_name(new_name):
            raise ValueError("Invalid new name.")
        destination = self.resolve((PurePosixPath(relative).parent / new_name).as_posix())
        if destination.exists():
            raise FileExistsError("An item with that name already exists.")
        source.rename(destination)
        return {"path": destination.relative_to(self.root).as_posix()}

    def delete(self, relative: str) -> dict[str, Any]:
        target = self.resolve(relative)
        if not target.exists() or target.is_symlink():
            raise FileNotFoundError("Asset not found.")
        if target.is_dir():
            shutil.rmtree(target)
        else:
            target.unlink()
        return {"deleted": relative}

    def stats(self) -> dict[str, Any]:
        total = 0
        files = 0
        folders = 0
        for current, dirs, names in os.walk(self.root, followlinks=False):
            dirs[:] = [name for name in dirs if not (Path(current) / name).is_symlink()]
            folders += len(dirs)
            for name in names:
                path = Path(current) / name
                if path.is_symlink():
                    continue
                try:
                    total += path.stat().st_size
                    files += 1
                except OSError:
                    continue
        usage = shutil.disk_usage(self.root)
        return {
            "root": str(self.root),
            "used_bytes": total,
            "file_count": files,
            "folder_count": folders,
            "disk_free_bytes": usage.free,
            "disk_total_bytes": usage.total,
        }
