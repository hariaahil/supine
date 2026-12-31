"""Discover local executables and run isolated, real diagnostics."""
from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
import tempfile
import time
import urllib.request
import wave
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
    if override and Path(override).is_file():
        return str(Path(override).resolve())
    for candidate in CANDIDATES.get(name, [name]):
        found = shutil.which(candidate)
        if found:
            return found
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
            except (OSError, subprocess.SubprocessError):
                pass
        result[name] = {"available": bool(path), "path": path, "version": version}
    return result


def _run_command(command: list[str], timeout: int = 30) -> subprocess.CompletedProcess:
    return subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)


def test_tool(name: str) -> dict:
    """Run a bounded, temporary-file diagnostic for one supported local tool."""
    if name not in CANDIDATES:
        raise ValueError("Unknown tool. Supported tools: " + ", ".join(CANDIDATES))
    started = time.monotonic()
    path = find_tool(name)
    if not path:
        return {"success": False, "detail": f"{name} was not found in PATH or its configured executable path.", "duration_ms": 0}

    try:
        with tempfile.TemporaryDirectory(prefix="frameforge-tool-test-") as temp_dir:
            temp = Path(temp_dir)
            if name == "ollama":
                model = os.environ.get("FRAMEFORGE_OLLAMA_MODEL", "qwen2.5:7b")
                request = urllib.request.Request("http://127.0.0.1:11434/api/tags", headers={"Accept": "application/json"})
                with urllib.request.urlopen(request, timeout=8) as response:
                    tags = json.loads(response.read().decode("utf-8"))
                models = [item.get("name", "") for item in tags.get("models", []) if isinstance(item, dict)]
                if model not in models:
                    return {"success": False, "detail": f"Ollama is responding, but configured model '{model}' is not installed. Installed: {', '.join(models) or 'none'}.", "duration_ms": int((time.monotonic() - started) * 1000)}
                payload = json.dumps({
                    "model": model,
                    "prompt": "Reply with exactly: FrameForge Ollama inference test passed.",
                    "stream": False,
                    "options": {"num_predict": 48},
                }).encode("utf-8")
                request = urllib.request.Request(
                    "http://127.0.0.1:11434/api/generate",
                    data=payload,
                    headers={"Content-Type": "application/json", "Accept": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(request, timeout=120) as response:
                    generated = json.loads(response.read().decode("utf-8"))
                answer = str(generated.get("response", "")).strip()
                if not answer:
                    raise RuntimeError("Ollama returned an empty inference response.")
                detail = f"Model {model} completed a real local inference request: {answer[:240]}"
            elif name == "blender":
                output = temp / "blender-diagnostic.png"
                script = (
                    "import bpy; "
                    "scene=bpy.context.scene; "
                    "scene.render.engine='BLENDER_WORKBENCH'; "
                    "scene.render.resolution_x=32; scene.render.resolution_y=32; "
                    "scene.render.resolution_percentage=100; "
                    "bpy.ops.object.camera_add(location=(4,-4,3)); "
                    "scene.camera=bpy.context.object; "
                    "scene.camera.rotation_euler=(1.1,0,0.78); "
                    "bpy.ops.mesh.primitive_cube_add(); "
                    f"scene.render.filepath={json.dumps(str(output))}; "
                    "bpy.ops.render.render(write_still=True); "
                    "print('FRAMEFORGE_BLENDER_DIAGNOSTIC_OK')"
                )
                result = _run_command([path, "--background", "--factory-startup", "--python-expr", script], timeout=90)
                if result.returncode != 0 or not output.is_file() or output.stat().st_size < 100:
                    raise RuntimeError((result.stderr or result.stdout or "Blender did not produce a diagnostic render.")[-1200:])
                detail = f"Blender launched headlessly, created a scene and rendered a {output.stat().st_size}-byte PNG."
            elif name == "ffmpeg":
                output = temp / "ffmpeg-diagnostic.mp4"
                result = _run_command([
                    path, "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "color=c=black:s=64x64:r=5:d=0.4",
                    "-an", "-c:v", "mpeg4", str(output),
                ], timeout=45)
                if result.returncode != 0 or not output.is_file() or output.stat().st_size < 100:
                    raise RuntimeError((result.stderr or result.stdout or "FFmpeg did not create a diagnostic MP4.")[-1200:])
                detail = f"FFmpeg encoded a real 64×64 diagnostic MP4 ({output.stat().st_size} bytes)."
            elif name == "ffprobe":
                sample = temp / "ffprobe-diagnostic.wav"
                with wave.open(str(sample), "wb") as wav:
                    wav.setnchannels(1)
                    wav.setsampwidth(2)
                    wav.setframerate(16000)
                    wav.writeframes(struct.pack("<h", 0) * 1600)
                result = _run_command([
                    path, "-v", "error", "-show_entries", "format=format_name",
                    "-of", "default=noprint_wrappers=1:nokey=1", str(sample),
                ], timeout=15)
                detected = (result.stdout or "").strip()
                if result.returncode != 0 or "wav" not in detected.lower():
                    raise RuntimeError((result.stderr or result.stdout or "FFprobe could not inspect the generated WAV sample.")[-1200:])
                detail = f"FFprobe successfully inspected a generated WAV sample; detected format: {detected}."
            else:  # piper
                model = os.environ.get("FRAMEFORGE_PIPER_MODEL", "").strip()
                if not model or not Path(model).is_file():
                    return {"success": False, "detail": "Piper is installed, but FRAMEFORGE_PIPER_MODEL is missing or does not point to an existing .onnx voice model.", "duration_ms": int((time.monotonic() - started) * 1000)}
                output = temp / "piper-diagnostic.wav"
                result = subprocess.run(
                    [path, "--model", model, "--output_file", str(output)],
                    input="FrameForge local voice test.",
                    capture_output=True,
                    text=True,
                    timeout=90,
                    check=False,
                )
                if result.returncode != 0 or not output.is_file() or output.stat().st_size < 1000:
                    raise RuntimeError((result.stderr or result.stdout or "Piper did not produce a valid WAV file.")[-1200:])
                detail = f"Piper synthesized a real voice sample using the configured model ({output.stat().st_size} bytes)."

        return {"success": True, "detail": detail, "duration_ms": int((time.monotonic() - started) * 1000)}
    except Exception as exc:
        return {
            "success": False,
            "detail": (str(exc).strip() or type(exc).__name__)[:1200],
            "duration_ms": int((time.monotonic() - started) * 1000),
        }
