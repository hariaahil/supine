"""Loopback-only authenticated API for the FrameForge desktop worker."""
from __future__ import annotations

import mimetypes
import os
import secrets
from urllib.parse import unquote
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, Header, HTTPException, BackgroundTasks, Request, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .asset_cache import AssetCache
from .local_library import LocalLibrary
from .job_store import JobStore
from .pipeline import run_job
from .provider_manager import ProviderManager
from .tooling import probe_tools, test_tool
from .storyboard_renderer import MAX_SCENES
from .cors import resolve_allowed_origins
from .movie_engine import comfyui_status


ROOT = Path(os.environ.get("FRAMEFORGE_DATA_DIR", Path.home() / ".frameforge")).expanduser().resolve()
ROOT.mkdir(parents=True, exist_ok=True)
TOKEN_FILE = ROOT / "worker.token"
if not TOKEN_FILE.exists():
    TOKEN_FILE.write_text(secrets.token_urlsafe(32), encoding="utf-8")
    try:
        TOKEN_FILE.chmod(0o600)
    except OSError:
        pass
TOKEN = TOKEN_FILE.read_text(encoding="utf-8").strip()

store = JobStore(ROOT)
cache = AssetCache(ROOT)
library = LocalLibrary(ROOT)
provider_manager = ProviderManager.from_environment()
WORKER_VERSION = "0.5.2"
app = FastAPI(title="FrameForge Local Worker", version=WORKER_VERSION)

ALLOWED_ORIGINS = resolve_allowed_origins(os.environ.get("FRAMEFORGE_ALLOWED_ORIGINS"))
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-File-Name"],
)


class StoryboardScene(BaseModel):
    scene: int = Field(ge=1, le=MAX_SCENES)
    title: str | None = Field(default=None, max_length=100)
    duration_seconds: float = Field(default=8, ge=1, le=180)
    narration: str = Field(default="", max_length=2_000)
    visual_description: str = Field(default="", max_length=700)
    camera: str | None = Field(default=None, max_length=300)
    motion: str | None = Field(default=None, max_length=300)
    transition: str | None = Field(default=None, max_length=200)


class JobRequest(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    narration: str | None = Field(default=None, max_length=12_000)
    aspect_ratio: Literal["16:9", "9:16", "1:1"] = "16:9"
    duration_label: Literal["60–90 seconds", "2–3 minutes", "3–5 minutes", "5–10 minutes", "Story-determined (90 seconds minimum)"] | None = None
    visual_engine: Literal["blender", "wan22"] = "blender"
    source_project_id: str | None = Field(default=None, max_length=64)
    storyboard: list[StoryboardScene] = Field(default_factory=list, max_length=MAX_SCENES)
    visual_plan: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_SCENES)


class AutoProductionRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=2_000)
    aspect_ratio: Literal["16:9", "9:16", "1:1"] = "16:9"
    duration_label: Literal["60–90 seconds", "2–3 minutes", "3–5 minutes", "5–10 minutes", "Story-determined (90 seconds minimum)"] = "Story-determined (90 seconds minimum)"
    visual_engine: Literal["blender", "wan22"] = "blender"
    story_bible_id: str | None = Field(default=None, max_length=64)


class LibraryFolderRequest(BaseModel):
    path: str = Field(min_length=1, max_length=500)


class LibraryRenameRequest(BaseModel):
    path: str = Field(min_length=1, max_length=500)
    new_name: str = Field(min_length=1, max_length=255)


class LibraryLocationRequest(BaseModel):
    path: str = Field(min_length=1, max_length=1000)


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1, max_length=12_000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=32)
    capability: str = Field(default="chat", min_length=1, max_length=64)
    temperature: float = Field(default=0.4, ge=0, le=2)
    max_tokens: int = Field(default=1200, ge=1, le=4096)


def auth(authorization: str | None):
    if not authorization or not secrets.compare_digest(
        authorization.removeprefix("Bearer ").strip(), TOKEN
    ):
        raise HTTPException(401, "Worker token missing or invalid. Read worker.token on this PC.")


def public_job(job: dict) -> dict:
    result = dict(job)
    output_path = result.pop("output_path", None)
    result["video_available"] = bool(
        output_path and Path(output_path).is_file() and result.get("status") == "completed"
    )
    return result


@app.get("/health")
def health():
    return {"ok": True, "service": "frameforge-local-worker", "version": WORKER_VERSION}


@app.get("/tools")
def tools(authorization: str | None = Header(default=None)):
    auth(authorization)
    return {"tools": probe_tools()}


@app.post("/tools/test/{tool_name}")
def run_tool_diagnostic(tool_name: str, authorization: str | None = Header(default=None)):
    """Run one authenticated, bounded diagnostic for a local production tool."""
    auth(authorization)
    if tool_name not in {"ollama", "blender", "piper", "ffmpeg", "ffprobe"}:
        raise HTTPException(404, "Unknown local tool diagnostic.")
    result = test_tool(tool_name)
    return {"tool": tool_name, **result}


@app.get("/movie-engine/status")
def movie_engine_status(authorization: str | None = Header(default=None)):
    """Report local ComfyUI/Wan readiness without exposing workflow contents or credentials."""
    auth(authorization)
    return comfyui_status()


@app.get("/providers")
def providers(authorization: str | None = Header(default=None)):
    auth(authorization)
    return {"providers": provider_manager.status(), "paid_usage_enabled": provider_manager.allow_paid}


@app.post("/ai/chat")
def ai_chat(request: ChatRequest, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return provider_manager.chat(
            [message.model_dump() for message in request.messages],
            capability=request.capability,
            temperature=request.temperature,
            max_tokens=request.max_tokens,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc


@app.get("/assets/stats")
def assets(authorization: str | None = Header(default=None)):
    auth(authorization)
    return cache.stats()



@app.get("/library")
def list_local_library(folder: str = "", authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return library.list_folder(folder)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc


@app.post("/library/folders", status_code=201)
def create_local_library_folder(request: LibraryFolderRequest, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return library.mkdir(request.path)
    except FileExistsError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/library/location")
def set_local_library_location(request: LibraryLocationRequest, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return library.set_root(request.path)
    except (OSError, ValueError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/library/upload", status_code=201)
async def upload_local_library_file(
    request: Request,
    folder: str = Query(default="", max_length=500),
    authorization: str | None = Header(default=None),
    x_file_name: str | None = Header(default=None, alias="X-File-Name"),
):
    auth(authorization)
    if not x_file_name:
        raise HTTPException(400, "X-File-Name header is required.")
    try:
        return await library.save_upload_stream(folder, unquote(x_file_name), request.stream())
    except FileExistsError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (ValueError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.patch("/library/files")
def rename_local_library_file(request: LibraryRenameRequest, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return library.rename(request.path, request.new_name)
    except FileExistsError as exc:
        raise HTTPException(409, str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.delete("/library/files")
def delete_local_library_file(path: str = Query(..., min_length=1, max_length=500), authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        return library.delete(path)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.get("/library/download")
def download_local_library_file(path: str = Query(..., min_length=1, max_length=500), authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        target = library.resolve(path)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    if not target.is_file():
        raise HTTPException(404, "Asset file not found.")
    return FileResponse(target, filename=target.name, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

@app.post("/jobs", status_code=202)
def create_job(request: JobRequest, background: BackgroundTasks, authorization: str | None = Header(default=None)):
    auth(authorization)
    job = store.create(request.title, request.model_dump(exclude_none=True))
    background.add_task(run_job, job["id"], store, cache)
    return public_job(job)


@app.post("/productions", status_code=202)
def create_local_production(
    request: AutoProductionRequest,
    background: BackgroundTasks,
    authorization: str | None = Header(default=None),
):
    auth(authorization)
    topic = " ".join(request.topic.split()).strip()
    title = topic if len(topic) <= 160 else topic[:157].rstrip() + "..."
    payload = {
        "auto_plan": True,
        "topic": topic,
        "aspect_ratio": request.aspect_ratio,
        "duration_label": request.duration_label,
        "visual_engine": request.visual_engine,
    }
    if request.story_bible_id:
        story_bible = store.get_story_bible(request.story_bible_id)
        if not story_bible:
            raise HTTPException(404, "Selected story bible was not found. Refresh the saved story list.")
        payload["story_bible_id"] = request.story_bible_id
        payload["story_bible"] = story_bible["payload"]
    job = store.create(title, payload)
    background.add_task(run_job, job["id"], store, cache)
    return public_job(job)


@app.get("/story-bibles")
def list_story_bibles(authorization: str | None = Header(default=None)):
    auth(authorization)
    return {"story_bibles": store.list_story_bibles()}


@app.get("/story-bibles/{story_bible_id}")
def get_story_bible(story_bible_id: str, authorization: str | None = Header(default=None)):
    auth(authorization)
    story_bible = store.get_story_bible(story_bible_id)
    if not story_bible:
        raise HTTPException(404, "Story bible not found")
    return {"story_bible": story_bible}


@app.get("/jobs")
def list_jobs(authorization: str | None = Header(default=None)):
    auth(authorization)
    return {"jobs": [public_job(job) for job in store.list()]}


@app.get("/jobs/summary")
def list_job_summaries(authorization: str | None = Header(default=None)):
    auth(authorization)
    return {"jobs": store.list_summaries()}


def retry_payload_for_failed_job(existing: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Re-plan narration when a failed job's saved script cannot meet its audio duration."""
    payload = existing.get("payload")
    if not isinstance(payload, dict):
        raise ValueError("The failed job has no saved production payload.")
    retry_payload = dict(payload)
    error = str(existing.get("error") or "").casefold()
    duration_failure = (
        "generated voice track is" in error and "outside the requested" in error
    ) or (
        "planned narration is approximately" in error and "below the" in error
    )
    if duration_failure:
        if not str(retry_payload.get("topic") or "").strip():
            raise ValueError("The failed short-narration job has no saved topic to re-plan.")
        retry_payload["auto_plan"] = True
        # A re-planned script invalidates scene/audio artifacts from the prior
        # narration; the retry still preserves the workspace for diagnosis.
        retry_payload["_invalidate_render_cache"] = True
        return retry_payload, True
    return retry_payload, False


@app.post("/jobs/{job_id}/retry", status_code=202)
def retry_job(
    job_id: str,
    background: BackgroundTasks,
    authorization: str | None = Header(default=None),
):
    auth(authorization)
    existing = store.get(job_id)
    if not existing:
        raise HTTPException(404, "Job not found")
    if existing.get("status") != "failed":
        raise HTTPException(409, "Only failed jobs can be retried.")
    try:
        retry_payload, replanned = retry_payload_for_failed_job(existing)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    try:
        retry = store.reset_for_retry(job_id, retry_payload)
    except (KeyError, ValueError) as exc:
        raise HTTPException(409, str(exc)) from exc
    background.add_task(run_job, job_id, store, cache)
    return {**public_job(retry), "replanned": replanned, "reused_job": True}


@app.get("/jobs/{job_id}/events")
def get_job_events(
    job_id: str,
    after: int = 0,
    limit: int = 100,
    authorization: str | None = Header(default=None),
):
    auth(authorization)
    if not store.get(job_id):
        raise HTTPException(404, "Job not found")
    return {"events": store.list_events(job_id, after=after, limit=limit)}


@app.get("/jobs/{job_id}/artifacts")
def list_job_artifacts(job_id: str, authorization: str | None = Header(default=None)):
    """List files owned by one production without exposing absolute PC paths."""
    auth(authorization)
    if not store.get(job_id):
        raise HTTPException(404, "Job not found")
    job_dir = (ROOT / "jobs" / job_id).resolve()
    if job_dir.parent != (ROOT / "jobs").resolve() or not job_dir.is_dir():
        return {"artifacts": []}
    artifacts = []
    for path in sorted(job_dir.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            relative = path.relative_to(job_dir).as_posix()
            stat = path.stat()
        except OSError:
            continue
        artifacts.append({
            "path": relative,
            "name": path.name,
            "size_bytes": stat.st_size,
            "modified": stat.st_mtime,
            "media_type": mimetypes.guess_type(path.name)[0] or "application/octet-stream",
        })
        if len(artifacts) >= 250:
            break
    return {"artifacts": artifacts}


@app.get("/jobs/{job_id}/artifact")
def read_job_artifact(
    job_id: str,
    path: str = Query(..., min_length=1, max_length=1000),
    authorization: str | None = Header(default=None),
):
    auth(authorization)
    if not store.get(job_id):
        raise HTTPException(404, "Job not found")
    job_dir = (ROOT / "jobs" / job_id).resolve()
    target = (job_dir / path).resolve()
    if job_dir not in target.parents or target.is_symlink() or not target.is_file():
        raise HTTPException(404, "Production artifact not found")
    return FileResponse(
        target,
        filename=target.name,
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/jobs/{job_id}/logs")
def read_job_logs(job_id: str, authorization: str | None = Header(default=None)):
    """Return bounded tails of actual process log files from this production."""
    auth(authorization)
    if not store.get(job_id):
        raise HTTPException(404, "Job not found")
    job_dir = (ROOT / "jobs" / job_id).resolve()
    if job_dir.parent != (ROOT / "jobs").resolve() or not job_dir.is_dir():
        return {"logs": []}
    logs = []
    for path in sorted(job_dir.rglob("*.log")):
        if path.is_symlink() or not path.is_file():
            continue
        try:
            size = path.stat().st_size
            with path.open("rb") as handle:
                handle.seek(max(0, size - 65536))
                content = handle.read(65536).decode("utf-8", errors="replace")
            logs.append({
                "path": path.relative_to(job_dir).as_posix(),
                "content": content,
                "size_bytes": size,
                "modified": path.stat().st_mtime,
                "truncated": size > 65536,
            })
        except OSError:
            continue
        if len(logs) >= 20:
            break
    return {"logs": logs}


@app.delete("/jobs/{job_id}")
def delete_local_job(job_id: str, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        deleted = store.delete_job(job_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"ok": True, "job_id": job_id, **deleted}


@app.delete("/jobs/cleanup/older")
def cleanup_older_productions(authorization: str | None = Header(default=None)):
    """Remove older finished/failed production activities while preserving the latest."""
    auth(authorization)
    return {"ok": True, **store.cleanup_old_finished_jobs()}


@app.get("/jobs/{job_id}")
def get_job(job_id: str, authorization: str | None = Header(default=None)):
    auth(authorization)
    job = store.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return public_job(job)


@app.get("/jobs/{job_id}/video")
def get_job_video(job_id: str, authorization: str | None = Header(default=None)):
    auth(authorization)
    job = store.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    if job.get("status") != "completed" or not job.get("output_path"):
        raise HTTPException(409, "The MP4 is not ready yet.")
    job_dir = (ROOT / "jobs" / job_id).resolve()
    output = Path(job["output_path"]).resolve()
    if job_dir not in output.parents or output.suffix.lower() != ".mp4":
        raise HTTPException(403, "The requested video path is outside this job's output directory.")
    if not output.is_file():
        raise HTTPException(404, "The MP4 output file is missing.")
    return FileResponse(
        output,
        media_type="video/mp4",
        filename=f"frameforge-{job_id}.mp4",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )
