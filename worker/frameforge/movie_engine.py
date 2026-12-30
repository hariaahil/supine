"""Local ComfyUI bridge for FrameForge's Wan 2.2 shot renderer.

The worker talks only to a loopback ComfyUI instance. Model weights and workflow
files are operator-installed; this module never downloads models or spends money.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlparse


DEFAULT_COMFYUI_URL = "http://127.0.0.1:8188"
WAN22_MODEL = {
    "id": "wan22-ti2v-5b",
    "name": "Wan 2.2 TI2V-5B",
    "license": "Apache-2.0",
    "license_url": "https://github.com/Wan-Video/Wan2.2",
    "modes": ["text-to-video", "image-to-video"],
    "target_vram_gb": 12,
    "manual_install_required": True,
}


class ComfyUIError(RuntimeError):
    """ComfyUI is unavailable, misconfigured, or returned an invalid result."""


def _loopback_url(value: str | None = None) -> str:
    raw = (value or os.environ.get("FRAMEFORGE_COMFYUI_URL") or DEFAULT_COMFYUI_URL).strip()
    parsed = urlparse(raw)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("ComfyUI must use an HTTP loopback URL; public and LAN endpoints are not allowed.")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("ComfyUI URL must not contain credentials, query parameters, or fragments.")
    return raw.rstrip("/")


def _request_json(url: str, payload: dict[str, Any] | None = None, timeout: int = 15) -> dict[str, Any]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data is not None else {},
        method="POST" if data is not None else "GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            result = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        raise ComfyUIError(f"ComfyUI request failed: {exc}") from exc
    if not isinstance(result, dict):
        raise ComfyUIError("ComfyUI returned an unexpected response.")
    return result


def _replace_tokens(value: Any, replacements: dict[str, Any]) -> Any:
    if isinstance(value, dict):
        return {key: _replace_tokens(item, replacements) for key, item in value.items()}
    if isinstance(value, list):
        return [_replace_tokens(item, replacements) for item in value]
    if isinstance(value, str):
        result: Any = value
        for token, replacement in replacements.items():
            if result == token:
                result = replacement
            elif isinstance(result, str):
                result = result.replace(token, str(replacement))
        return result
    return value


class ComfyUIClient:
    """Small, dependency-free client for the ComfyUI HTTP API."""

    def __init__(self, base_url: str | None = None, client_id: str = "frameforge-worker"):
        self.base_url = _loopback_url(base_url)
        self.client_id = client_id

    def status(self) -> dict[str, Any]:
        stats = _request_json(f"{self.base_url}/system_stats")
        queue = _request_json(f"{self.base_url}/queue")
        devices = stats.get("devices", [])
        return {
            "available": True,
            "queue_running": len(queue.get("queue_running", [])),
            "queue_pending": len(queue.get("queue_pending", [])),
            "devices": [
                {
                    "name": str(device.get("name", "GPU")),
                    "type": str(device.get("type", "")),
                    "vram_total": device.get("vram_total"),
                    "vram_free": device.get("vram_free"),
                }
                for device in devices if isinstance(device, dict)
            ],
            "wan22_model": WAN22_MODEL,
            "workflow_configured": bool(os.environ.get("FRAMEFORGE_WAN22_WORKFLOW", "").strip()),
        }

    @staticmethod
    def load_workflow(path: str | Path) -> dict[str, Any]:
        workflow_path = Path(path).expanduser()
        if not workflow_path.is_file():
            raise ComfyUIError(f"Wan 2.2 ComfyUI workflow file not found: {workflow_path}")
        try:
            workflow = json.loads(workflow_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ComfyUIError(f"Could not read the Wan 2.2 workflow JSON: {exc}") from exc
        if not isinstance(workflow, dict) or not workflow:
            raise ComfyUIError("Wan 2.2 workflow must be a non-empty ComfyUI API-format JSON object.")
        return workflow

    def queue_workflow(
        self,
        workflow: dict[str, Any],
        prompt: str,
        negative_prompt: str = "",
        seed: int = 0,
        timeout: int = 30,
    ) -> str:
        if not prompt.strip():
            raise ValueError("A visual prompt is required for Wan 2.2 generation.")
        if not isinstance(workflow, dict) or not workflow:
            raise ValueError("A non-empty ComfyUI API workflow is required.")
        prepared = _replace_tokens(workflow, {
            "__FRAMEFORGE_PROMPT__": prompt.strip(),
            "__FRAMEFORGE_NEGATIVE_PROMPT__": negative_prompt.strip(),
            "__FRAMEFORGE_SEED__": int(seed),
        })
        response = _request_json(
            f"{self.base_url}/prompt",
            {"prompt": prepared, "client_id": self.client_id},
            timeout=timeout,
        )
        prompt_id = response.get("prompt_id")
        if not isinstance(prompt_id, str) or not prompt_id:
            raise ComfyUIError("ComfyUI did not return a prompt_id; check the workflow node graph.")
        return prompt_id

    def wait_for_outputs(
        self,
        prompt_id: str,
        timeout: int = 3600,
        poll_interval: float = 2.0,
    ) -> list[dict[str, str]]:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", prompt_id):
            raise ValueError("Invalid ComfyUI prompt identifier.")
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            history = _request_json(f"{self.base_url}/history/{prompt_id}")
            entry = history.get(prompt_id)
            if isinstance(entry, dict):
                status = entry.get("status", {})
                if isinstance(status, dict) and status.get("status_str") == "error":
                    raise ComfyUIError("Wan 2.2 workflow failed in ComfyUI; inspect its console for node diagnostics.")
                outputs = entry.get("outputs", {})
                files: list[dict[str, str]] = []
                if isinstance(outputs, dict):
                    for node_output in outputs.values():
                        if not isinstance(node_output, dict):
                            continue
                        for output_type in ("videos", "gifs", "images"):
                            values = node_output.get(output_type, [])
                            if not isinstance(values, list):
                                continue
                            for item in values:
                                if not isinstance(item, dict) or not item.get("filename"):
                                    continue
                                filename = str(item["filename"])
                                subfolder = str(item.get("subfolder", ""))
                                kind = str(item.get("type", "output"))
                                files.append({"filename": filename, "subfolder": subfolder, "type": kind})
                if files:
                    return files
                if isinstance(status, dict) and status.get("completed") is True:
                    raise ComfyUIError("ComfyUI completed the workflow but returned no video, GIF, or image outputs.")
            time.sleep(max(0.2, poll_interval))
        raise ComfyUIError(f"Timed out waiting for ComfyUI prompt {prompt_id} after {timeout} seconds.")

    def download_output(self, item: dict[str, str], destination: str | Path, timeout: int = 120) -> Path:
        filename = Path(item.get("filename", "")).name
        subfolder = item.get("subfolder", "")
        output_type = item.get("type", "output")
        if not filename or filename in {".", ".."}:
            raise ValueError("ComfyUI output has an invalid filename.")
        if output_type not in {"output", "temp"}:
            raise ValueError("Only ComfyUI output and temporary artifacts can be retrieved.")
        normalized_subfolder = subfolder.replace("\\", "/")
        if normalized_subfolder.startswith("/") or ".." in normalized_subfolder.split("/"):
            raise ValueError("ComfyUI output subfolder is invalid.")
        query = urllib.parse.urlencode({"filename": filename, "subfolder": subfolder, "type": output_type})
        request = urllib.request.Request(f"{self.base_url}/view?{query}")
        target = Path(destination)
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(target.suffix + ".part")
        total_bytes = 0
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response, temporary.open("wb") as output:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    output.write(chunk)
                    total_bytes += len(chunk)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            temporary.unlink(missing_ok=True)
            raise ComfyUIError(f"Could not retrieve ComfyUI output {filename}: {exc}") from exc
        if total_bytes < 1024:
            temporary.unlink(missing_ok=True)
            raise ComfyUIError(f"ComfyUI output {filename} is unexpectedly small.")
        temporary.replace(target)
        return target


def stable_shot_seed(job_id: str, scene_number: int) -> int:
    """Return the same generation seed when a failed shot is retried."""
    digest = hashlib.sha256(f"{job_id}:{int(scene_number)}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big")


def build_cinematic_shot_prompt(scene: dict[str, Any], story_bible: dict[str, Any] | None = None) -> str:
    """Build a grounded cinematic prompt while retaining locked story-bible details."""
    description = str(scene.get("visual_description", "")).strip()
    if not description:
        raise ValueError("Every Wan 2.2 shot needs a visual description.")
    character_notes = ""
    if isinstance(story_bible, dict):
        characters = story_bible.get("characters", [])
        by_id = {
            str(item.get("id")): item
            for item in characters
            if isinstance(item, dict) and item.get("id")
        } if isinstance(characters, list) else {}
        selected = [by_id[item] for item in scene.get("characters", []) if item in by_id]
        if selected:
            character_notes = " Character continuity: " + "; ".join(
                f"{item.get('name', item.get('id'))}: costume {item.get('costume', '')}; distinctive features: {item.get('distinctive_features', '')}"
                for item in selected
            )
    return (
        "Epic cinematic photorealistic movie shot, realistic materials, physically plausible lighting, "
        "professional film cinematography. " + description +
        " Camera: " + str(scene.get("camera") or "cinematic establishing shot") +
        ". Motion: " + str(scene.get("motion") or "natural continuous movement") +
        ". Continuity: " + str(scene.get("continuity") or "") + character_notes +
        ". No captions, no text, no watermark. Maintain the same characters, costume, geography and lighting established by the story bible."
    )


def comfyui_status() -> dict[str, Any]:
    """Return a safe, non-failing status payload for the authenticated worker API."""
    try:
        return ComfyUIClient().status()
    except (ComfyUIError, ValueError) as exc:
        return {
            "available": False,
            "error": str(exc),
            "wan22_model": WAN22_MODEL,
            "workflow_configured": bool(os.environ.get("FRAMEFORGE_WAN22_WORKFLOW", "").strip()),
        }
