"""Discover local executables without starting network-facing services."""
from __future__ import annotations
import os, shutil, subprocess
from pathlib import Path

CANDIDATES = {
    "blender": ["blender"],
    "ffmpeg": ["ffmpeg"],
    "ffprobe": ["ffprobe"],
    "ollama": ["ollama"],
    "piper": ["piper"],
}

def find_tool(name: str) -> str | None:
    override = os.environ.get(f"FRAMEFORGE_{name.upper()}_PATH")
    if override and Path(override).is_file(): return str(Path(override).resolve())
    for candidate in CANDIDATES.get(name, [name]):
        found = shutil.which(candidate)
        if found: return found
    return None

def probe_tools() -> dict:
    result = {}
    for name in CANDIDATES:
        path = find_tool(name)
        version = None
        if path:
            try:
                p = subprocess.run([path, "--version"], capture_output=True, text=True, timeout=8)
                version = (p.stdout or p.stderr).strip().splitlines()[0][:160]
            except (OSError, subprocess.SubprocessError): pass
        result[name] = {"available": bool(path), "path": path, "version": version}
    return result
