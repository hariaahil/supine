"""Storyboard-driven local Blender -> Piper -> FFmpeg production pipeline."""
from __future__ import annotations

import json
import os
import subprocess
import threading
import time
from pathlib import Path

from .job_store import JobStore
from .local_planner import generate_production_plan, validate_narration_duration
from .movie_engine import ComfyUIClient, ComfyUIError, build_cinematic_shot_prompt, stable_shot_seed
from .storyboard_renderer import BLENDER_SCRIPT, blender_payload, normalize_storyboard, resolution_for_aspect_ratio
from .tooling import find_tool


_PIPELINE_LOCK = threading.Lock()


def _append_job_log(path: Path, tool: str, detail: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", errors="replace") as handle:
        handle.write(f"\n[{time.strftime('%H:%M:%S')}] {tool}: {detail}\n")
        handle.flush()


def _run(
    command: list[str],
    timeout: int,
    label: str,
    log_path: Path | None = None,
) -> subprocess.CompletedProcess[str]:
    if log_path is None:
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(f"{label} timed out after {timeout} seconds.") from exc
        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "No diagnostic output.")[-3000:]
            raise RuntimeError(f"{label} failed: {detail}")
        return result

    log_path.parent.mkdir(parents=True, exist_ok=True)
    output_lines: list[str] = []
    with log_path.open("a", encoding="utf-8", errors="replace") as log_file:
        log_file.write(f"\n[{time.strftime('%H:%M:%S')}] START {label}\n")
        log_file.flush()
        process = subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
        )

        def capture_output() -> None:
            if process.stdout is None:
                return
            for line in process.stdout:
                output_lines.append(line)
                log_file.write(line)
                log_file.flush()

        reader = threading.Thread(target=capture_output, daemon=True)
        reader.start()
        try:
            return_code = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            process.kill()
            process.wait()
            reader.join(timeout=5)
            log_file.write(f"\n[{time.strftime('%H:%M:%S')}] TIMEOUT {label} after {timeout}s\n")
            log_file.flush()
            raise RuntimeError(f"{label} timed out after {timeout} seconds.") from exc
        reader.join(timeout=5)
        log_file.write(f"\n[{time.strftime('%H:%M:%S')}] EXIT {label}: {return_code}\n")
        log_file.flush()
    result = subprocess.CompletedProcess(command, return_code, "".join(output_lines), "")
    if result.returncode != 0:
        detail = result.stdout[-3000:] or "No diagnostic output."
        raise RuntimeError(f"{label} failed: {detail}")
    return result

def _run_blender_with_progress(
    command: list[str],
    timeout: int,
    log_path: Path,
    progress_path: Path,
    job_id: str,
    scenes: list[dict],
    store: JobStore,
) -> None:
    """Run Blender while converting its per-scene progress file into durable checkpoints."""
    started = time.monotonic()
    completed_scenes = 0
    active_scene = 0
    with log_path.open("a", encoding="utf-8", errors="replace") as log_file:
        log_file.write(f"\n[{time.strftime('%H:%M:%S')}] START Blender storyboard render\n")
        log_file.flush()
        process = subprocess.Popen(command, stdout=log_file, stderr=subprocess.STDOUT, text=True)
        try:
            while process.poll() is None:
                if time.monotonic() - started > timeout:
                    process.kill()
                    process.wait()
                    raise RuntimeError(f"Blender storyboard rendering timed out after {timeout} seconds.")

                if progress_path.is_file():
                    try:
                        progress = json.loads(progress_path.read_text(encoding="utf-8"))
                    except (OSError, json.JSONDecodeError):
                        progress = {}
                    total = max(1, int(progress.get("total", len(scenes))))
                    count = max(0, min(total, int(progress.get("completed", 0))))
                    if progress.get("status") == "running" and count < total and active_scene != count + 1:
                        active_scene = count + 1
                        scene_title = str(scenes[count].get("title") or f"Scene {active_scene}")
                        store.checkpoint(
                            job_id,
                            f"blender_scene_{active_scene:02d}",
                            "running",
                            f"Blender is building and rendering scene {active_scene} of {total}: {scene_title}.",
                        )
                    if count > completed_scenes:
                        for scene_number in range(completed_scenes + 1, count + 1):
                            scene_title = str(scenes[scene_number - 1].get("title") or f"Scene {scene_number}")
                            store.checkpoint(
                                job_id,
                                f"blender_scene_{scene_number:02d}",
                                "complete",
                                f"Rendered scene {scene_number} of {total}: {scene_title}.",
                            )
                        completed_scenes = count
                        active_scene = count + 1
                        store.update(
                            job_id,
                            stage="3d_render",
                            progress=25 + int(25 * completed_scenes / total),
                        )
                time.sleep(0.5)

            if process.returncode != 0:
                log_file.flush()
                log_contents = log_path.read_text(encoding="utf-8", errors="replace")
                raise RuntimeError("Blender storyboard rendering failed: " + log_contents[-3000:])
            log_file.write(f"\n[{time.strftime('%H:%M:%S')}] EXIT Blender storyboard render: 0\n")
            log_file.flush()
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()


def _probe_duration(ffprobe: str, path: Path, log_path: Path | None = None) -> float:
    result = _run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        45,
        f"Audio validation for {path.name}",
        log_path,
    )
    try:
        duration = float(json.loads(result.stdout)["format"]["duration"])
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"FFprobe could not determine the duration of {path.name}.") from exc
    if duration <= 0:
        raise RuntimeError(f"Generated audio {path.name} is empty.")
    return duration


def _validate_spoken_duration(spoken_seconds: float, duration_bounds: tuple[int, int] | None, duration_label: str | None) -> None:
    """Reject overlong narration; final MP4 validation owns the minimum duration.

    Scene clips include a small visual tail after each voice track, so spoken
    audio may be fractionally shorter than the requested runtime while the
    finished video still satisfies it.
    """
    if duration_bounds and spoken_seconds > duration_bounds[1]:
        raise RuntimeError(
            f"The generated voice track is {spoken_seconds:.1f} seconds, above the requested "
            f"{duration_label} maximum ({duration_bounds[1]} seconds). "
            "The project and scene outputs were preserved; revise the narration and retry."
        )


def _probe_video_duration(ffprobe: str, path: Path, log_path: Path | None = None) -> float:
    result = _run(
        [
            ffprobe, "-v", "error", "-show_entries",
            "format=duration:stream=codec_type", "-of", "json", str(path),
        ],
        45,
        f"Shot video validation for {path.name}",
        log_path,
    )
    try:
        data = json.loads(result.stdout)
        duration = float(data["format"]["duration"])
        has_video = any(item.get("codec_type") == "video" for item in data["streams"])
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"FFprobe could not read generated shot {path.name}.") from exc
    if not has_video or duration <= 0:
        raise RuntimeError(f"Generated shot {path.name} does not contain a valid video stream.")
    return duration


def _probe_av_duration(ffprobe: str, path: Path, log_path: Path | None = None) -> float:
    """Return duration only when an artifact contains both usable audio and video."""
    result = _run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration:stream=codec_type",
         "-of", "json", str(path)],
        45, f"Scene clip validation for {path.name}", log_path,
    )
    try:
        data = json.loads(result.stdout)
        duration = float(data["format"]["duration"])
        kinds = {item.get("codec_type") for item in data["streams"]}
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"FFprobe could not read scene clip {path.name}.") from exc
    if duration <= 0 or not {"audio", "video"}.issubset(kinds):
        raise RuntimeError(f"Scene clip {path.name} must contain valid audio and video.")
    return duration


def _validate_mp4(ffprobe: str, output: Path, expected_size: tuple[int, int], log_path: Path | None = None) -> dict:
    if not output.is_file() or output.stat().st_size < 50_000:
        raise RuntimeError("MP4 validation failed: the output file is missing or unexpectedly small.")
    result = _run(
        [
            ffprobe, "-v", "error", "-show_entries",
            "format=duration:stream=codec_type,width,height,avg_frame_rate",
            "-of", "json", str(output),
        ],
        45,
        "Final MP4 validation",
        log_path,
    )
    try:
        data = json.loads(result.stdout)
        streams = data["streams"]
        duration = float(data["format"]["duration"])
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError("FFprobe could not read the final MP4 metadata.") from exc
    video = next((stream for stream in streams if stream.get("codec_type") == "video"), None)
    audio = next((stream for stream in streams if stream.get("codec_type") == "audio"), None)
    if video is None or audio is None:
        raise RuntimeError("MP4 validation failed: both video and audio streams are required.")
    actual_size = (int(video.get("width", 0)), int(video.get("height", 0)))
    if actual_size != expected_size:
        raise RuntimeError(f"MP4 resolution mismatch: expected {expected_size[0]}x{expected_size[1]}, got {actual_size[0]}x{actual_size[1]}.")
    if duration < 1.5:
        raise RuntimeError("MP4 validation failed: the finished video is too short.")
    return {
        "duration_seconds": round(duration, 3),
        "width": actual_size[0],
        "height": actual_size[1],
        "frame_rate": video.get("avg_frame_rate"),
        "has_video": True,
        "has_audio": True,
        "file_size_bytes": output.stat().st_size,
    }


def _run_job_locked(jid: str, store: JobStore, cache=None):
    job = store.get(jid)
    if not job:
        return

    payload = job["payload"]
    invalidate_render_cache = bool(payload.pop("_invalidate_render_cache", False))
    if "_invalidate_render_cache" in job["payload"]:
        store.update_payload(jid, payload)
    title = job["title"]
    current_stage = "preflight"
    work = store.root / "jobs" / jid
    work.mkdir(parents=True, exist_ok=True)
    process_log = work / "process.log"

    try:
        store.update(jid, status="running", stage="preflight", progress=2, error=None)
        store.checkpoint(jid, "preflight", "running", "Checking the local worker, Blender, Piper, FFmpeg, FFprobe and configured voice model.")

        visual_engine = str(payload.get("visual_engine", "blender")).strip().lower()
        if visual_engine not in {"blender", "wan22"}:
            raise RuntimeError("visual_engine must be either 'blender' or 'wan22'.")
        blender = find_tool("blender") if visual_engine == "blender" else None
        ffmpeg = find_tool("ffmpeg")
        ffprobe = find_tool("ffprobe")
        piper = find_tool("piper")
        required_tools = [("ffmpeg", ffmpeg), ("ffprobe", ffprobe), ("piper", piper)]
        if visual_engine == "blender":
            required_tools.append(("blender", blender))
        missing = [name for name, path in required_tools if not path]
        if missing:
            raise RuntimeError("Missing required open-source tools: " + ", ".join(missing) + ". Install them and restart the FrameForge worker.")

        model = os.environ.get("FRAMEFORGE_PIPER_MODEL")
        if not model or not Path(model).is_file():
            raise RuntimeError("Set FRAMEFORGE_PIPER_MODEL to a downloaded Piper voice .onnx model before production.")
        store.checkpoint(jid, "preflight", "complete", "All required local tools and the Piper voice model are available.")

        if payload.get("auto_plan") is True:
            current_stage = "local_research"
            ollama = find_tool("ollama")
            if not ollama:
                raise RuntimeError("Ollama is not installed or not available in PATH. Install Ollama, pull the configured local model, then restart FrameForge.")
            store.update(jid, stage="local_research", progress=5)
            store.checkpoint(jid, "local_research", "running", "Director Mode is researching the story and preparing a source-grounded production brief.")
            previous_story_bible = payload.get("story_bible")
            if not isinstance(previous_story_bible, dict) and payload.get("story_bible_id"):
                saved_bible = store.get_story_bible(str(payload["story_bible_id"]))
                if not saved_bible:
                    raise RuntimeError("The selected story bible no longer exists. Refresh saved stories and retry.")
                previous_story_bible = saved_bible["payload"]
            def planner_progress(activity_stage: str, activity_status: str, detail: str) -> None:
                store.checkpoint(jid, activity_stage, activity_status, detail)
                _append_job_log(process_log, "Ollama / research", f"{activity_stage} {activity_status}: {detail}")
                if activity_stage == "research_sources":
                    progress = 7 if activity_status == "complete" else 5
                elif activity_stage == "ollama_planning":
                    progress = 12 if activity_status == "complete" else 9
                elif activity_stage == "narration_validation":
                    progress = 14
                elif activity_stage == "script_storyboard":
                    progress = 18
                else:
                    progress = 5
                store.update(jid, stage="local_research", progress=progress)

            plan = generate_production_plan(
                topic=str(payload.get("topic", title)),
                aspect_ratio=str(payload.get("aspect_ratio", "16:9")),
                duration_label=str(payload.get("duration_label", "2–3 minutes")),
                story_bible=previous_story_bible if isinstance(previous_story_bible, dict) else None,
                progress_callback=planner_progress,
                visual_engine=str(payload.get("visual_engine", "blender")),
            )
            title = plan["title"]
            payload.update({
                "auto_plan": False,
                "narration": plan["narration"],
                "storyboard": plan["storyboard"],
                "visual_plan": plan["visual_plan"],
                "research_notes": plan["research_notes"],
                "plan": plan,
                "planner": plan["planner"],
                "production_mode": plan.get("production_mode", "educational"),
            })
            if isinstance(plan.get("story_bible"), dict):
                saved_bible = store.save_story_bible(
                    str(payload.get("story_bible_id") or "") or None,
                    title,
                    plan["story_bible"],
                )
                payload["story_bible_id"] = saved_bible["id"]
                payload["story_bible"] = saved_bible["payload"]
                store.checkpoint(
                    jid,
                    "story_bible",
                    "complete",
                    f"Saved story bible version {saved_bible['version']} with {len(saved_bible['payload'].get('characters', []))} locked character identities.",
                )
            store.update_payload(jid, payload)
            store.update(jid, title=title, stage="script_storyboard", progress=18)
            store.checkpoint(
                jid,
                "script_storyboard",
                "complete",
                f"Production plan ready: {len(plan['storyboard'])} scenes, {plan['narration_word_count']} spoken words, and {len(plan['sources'])} source references.",
            )
            store.checkpoint(jid, "local_research", "complete", json.dumps({
                "model": plan["planner"]["model"],
                "sources": len(plan["sources"]),
                "scenes": len(plan["storyboard"]),
                "story_bible_id": payload.get("story_bible_id"),
                "story_characters": len((payload.get("story_bible") or {}).get("characters", [])),
            }))

        current_stage = "preflight"
        scenes = normalize_storyboard(payload)
        duration_label = payload.get("duration_label")
        planned_narration = " ".join(scene.get("narration", "") for scene in scenes)
        estimated_spoken_seconds = validate_narration_duration(
            planned_narration, str(duration_label or "")
        )
        if estimated_spoken_seconds is not None:
            store.checkpoint(
                jid,
                "narration_preflight",
                "complete",
                f"Planned narration is approximately {estimated_spoken_seconds:.1f}s at the measured Piper speaking rate.",
            )
        aspect_ratio = str(payload.get("aspect_ratio", "16:9"))
        width, height = resolution_for_aspect_ratio(aspect_ratio)
        store.checkpoint(jid, "preflight", "complete", json.dumps({
            "blender": blender, "ffmpeg": ffmpeg, "ffprobe": ffprobe, "piper": piper, "visual_engine": payload.get("visual_engine", "blender"),
            "scene_count": len(scenes), "resolution": [width, height],
        }))

        scene_dir = work / "scenes"
        scene_dir.mkdir(parents=True, exist_ok=True)
        image_paths: list[str] = []
        generated_video_paths: list[Path] = []

        current_stage = "scene_design"
        store.update(jid, stage="scene_design", progress=18 if payload.get("planner") else 10)
        if visual_engine == "wan22":
            workflow_path = os.environ.get("FRAMEFORGE_WAN22_WORKFLOW", "").strip()
            if not workflow_path:
                raise RuntimeError("Wan 2.2 was selected, but FRAMEFORGE_WAN22_WORKFLOW is not configured. Install a compatible API-format ComfyUI workflow manually.")
            try:
                comfy = ComfyUIClient()
                workflow = comfy.load_workflow(workflow_path)
                status = comfy.status()
            except (ComfyUIError, ValueError) as exc:
                raise RuntimeError(f"Wan 2.2 preflight failed: {exc}") from exc
            if not status.get("available"):
                raise RuntimeError("ComfyUI is not available on this PC. Start the local ComfyUI server and retry.")
            store.checkpoint(jid, "scene_design", "complete", f"Prepared {len(scenes)} Wan 2.2 shots at {width}×{height}; workflow loaded from the operator-configured API JSON.")
            current_stage = "wan22_render"
            store.update(jid, stage="wan22_render", progress=25)
            store.checkpoint(jid, "wan22_render", "running", f"Wan 2.2 is generating {len(scenes)} moving shots through local ComfyUI.")
            for index, scene in enumerate(scenes):
                scene_number = index + 1
                shot_path = scene_dir / f"shot_{scene_number:03d}.mp4"
                if not invalidate_render_cache and shot_path.is_file() and shot_path.stat().st_size > 50_000:
                    try:
                        cached_duration = _probe_video_duration(ffprobe, shot_path, process_log)
                        generated_video_paths.append(shot_path)
                        store.checkpoint(jid, f"wan22_scene_{scene_number:03d}", "complete", f"Reused validated Wan shot {shot_path.name} ({cached_duration:.1f}s).")
                        continue
                    except RuntimeError:
                        shot_path.unlink(missing_ok=True)
                prompt = build_cinematic_shot_prompt(scene, payload.get("story_bible"))
                store.checkpoint(jid, f"wan22_scene_{scene_number:03d}", "running", f"ComfyUI is generating moving shot {scene_number}/{len(scenes)}: {scene['title']}.")
                try:
                    prompt_id = comfy.queue_workflow(workflow, prompt, negative_prompt="low quality, blurry, deformed anatomy, duplicate people, text, subtitles, watermark", seed=stable_shot_seed(jid, scene_number))
                    outputs = comfy.wait_for_outputs(prompt_id, timeout=int(os.environ.get("FRAMEFORGE_WAN22_TIMEOUT", "3600")))
                    video_output = next((item for item in outputs if Path(item["filename"]).suffix.lower() in {".mp4", ".webm", ".mov", ".mkv"}), None)
                    if not video_output:
                        raise ComfyUIError("Wan 2.2 workflow returned no video file. Configure a video output node in the API workflow.")
                    comfy.download_output(video_output, shot_path)
                except (ComfyUIError, ValueError) as exc:
                    raise RuntimeError(f"Wan 2.2 shot {scene_number} failed: {exc}") from exc
                if not shot_path.is_file() or shot_path.stat().st_size < 50_000:
                    raise RuntimeError(f"Wan 2.2 shot {scene_number} is missing or too small after download.")
                shot_duration = _probe_video_duration(ffprobe, shot_path, process_log)
                generated_video_paths.append(shot_path)
                store.checkpoint(jid, f"wan22_scene_{scene_number:03d}", "complete", f"Generated and validated moving shot {shot_path.name} ({shot_duration:.1f}s, {shot_path.stat().st_size:,} bytes).")
                store.update(jid, stage="wan22_render", progress=25 + int(25 * (index + 1) / len(scenes)))
            store.checkpoint(jid, "wan22_render", "complete", f"Generated and verified {len(generated_video_paths)} moving shots with local ComfyUI.")
        else:
            store.checkpoint(jid, "scene_design", "running", f"Preparing {len(scenes)} Blender scene layouts at {width}×{height}.")
            image_paths = [str((scene_dir / f"scene_{index + 1:02d}.png").resolve()) for index in range(len(scenes))]
            video_paths = [str((scene_dir / f"scene_{index + 1:02d}.mp4").resolve()) for index in range(len(scenes))]
            progress_path = work / "blender-progress.json"
            store.checkpoint(jid, "scene_design", "complete", f"Prepared {len(scenes)} scene layouts. Per-scene render specifications are saved.")
            current_stage = "3d_render"
            store.update(jid, stage="3d_render", progress=25)
            store.checkpoint(jid, "3d_render", "running", f"Validating saved Blender outputs and rendering only missing or invalid scenes ({len(scenes)} total).")
            generated_video_paths = []
            for index, scene in enumerate(scenes):
                scene_number = index + 1
                poster = Path(image_paths[index])
                scene_video = Path(video_paths[index])
                poster_valid = not invalidate_render_cache and poster.is_file() and poster.stat().st_size > 10_000
                video_valid = False
                if not invalidate_render_cache and scene_video.is_file() and scene_video.stat().st_size > 50_000:
                    try:
                        cached_duration = _probe_video_duration(ffprobe, scene_video, process_log)
                        video_valid = cached_duration >= 1.0
                    except RuntimeError:
                        video_valid = False
                if not (poster_valid and video_valid):
                    spec_path = work / f"storyboard_render_scene_{scene_number:03d}.json"
                    spec_path.write_text(json.dumps(blender_payload(
                        [scene], width, height, [image_paths[index]],
                        payload.get("story_bible"), str(progress_path), [video_paths[index]],
                    ), ensure_ascii=False), encoding="utf-8")
                    blender_script = work / "render_storyboard.py"
                    blender_script.write_text(BLENDER_SCRIPT, encoding="utf-8")
                    store.checkpoint(jid, f"blender_scene_{scene_number:02d}", "running",
                                     f"Rendering missing or invalid Blender scene {scene_number}/{len(scenes)}: {scene['title']}.")
                    _run_blender_with_progress(
                        [blender, "-b", "--python", str(blender_script), "--", str(spec_path)],
                        7200, process_log, progress_path, jid, [scene], store,
                    )
                    if not poster.is_file() or poster.stat().st_size < 10_000:
                        raise RuntimeError(f"Blender did not produce a valid poster for scene {scene_number}.")
                    frame_pattern = str(scene_video.with_suffix("")) + "_frame_%04d.png"
                    _run(
                        [ffmpeg, "-y", "-framerate", "24", "-start_number", "1",
                         "-i", frame_pattern, "-an", "-c:v", "libx264", "-preset", "medium",
                         "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                         str(scene_video)],
                        7200, f"FFmpeg encode Blender scene {scene_number}", process_log,
                    )
                    if not scene_video.is_file() or scene_video.stat().st_size < 50_000:
                        raise RuntimeError(f"FFmpeg did not produce an animated video for scene {scene_number}.")
                    _probe_video_duration(ffprobe, scene_video, process_log)
                    store.checkpoint(jid, f"blender_scene_{scene_number:02d}", "complete",
                                     f"Rendered and preserved Blender scene {scene_number}: {scene['title']}.")
                else:
                    store.checkpoint(jid, f"blender_scene_{scene_number:02d}", "complete",
                                     f"Reused validated Blender scene {scene_number} ({cached_duration:.1f}s).")
                generated_video_paths.append(scene_video)
                store.update(jid, stage="3d_render", progress=25 + int(25 * (index + 1) / len(scenes)))
            store.update(jid, stage="3d_render", progress=50)
            store.checkpoint(jid, "3d_render", "complete",
                             f"Validated and preserved {len(generated_video_paths)} animated Blender scenes and {len(image_paths)} posters.")
        current_stage = "narration"
        store.update(jid, stage="narration", progress=55)
        store.checkpoint(jid, "narration", "running", f"Piper is generating {len(scenes)} scene-aligned voice tracks while FFmpeg synchronizes them with animated {visual_engine} shots.")

        clips_dir = work / "clips"
        clips_dir.mkdir(parents=True, exist_ok=True)
        clip_paths: list[Path] = []
        audio_durations: list[float] = []
        total_scenes = len(scenes)
        for index, scene in enumerate(scenes):
            scene_number = index + 1
            activity_key = f"narration_scene_{scene_number:02d}"
            store.checkpoint(
                jid,
                activity_key,
                "running",
                f"Piper is generating narration for scene {scene_number} of {total_scenes}: {scene['title']}.",
            )
            wav = work / f"narration_{index + 1:02d}.wav"
            store.checkpoint(
                jid,
                f"piper_scene_{scene_number:02d}",
                "running",
                f"Piper is synthesizing voice audio for scene {scene_number} of {total_scenes}: {scene['title']}.",
            )
            wav_valid = not invalidate_render_cache and wav.is_file() and wav.stat().st_size >= 1000
            if wav_valid:
                try:
                    audio_duration = _probe_duration(ffprobe, wav, process_log)
                except RuntimeError:
                    wav_valid = False
            if not wav_valid:
                store.checkpoint(jid, f"piper_scene_{scene_number:02d}", "running",
                                 f"Generating missing or invalid Piper narration for scene {scene_number}: {scene['title']}.")
                try:
                    with process_log.open("a", encoding="utf-8", errors="replace") as log_file:
                        log_file.write(f"\n[{time.strftime('%H:%M:%S')}] START Piper scene {scene_number}\n")
                        log_file.flush()
                        tts = subprocess.run(
                            [piper, "--model", model, "--output_file", str(wav)],
                            input=scene["narration"], text=True, stdout=log_file,
                            stderr=subprocess.STDOUT, timeout=600,
                        )
                        log_file.write(f"\n[{time.strftime('%H:%M:%S')}] EXIT Piper scene {scene_number}: {tts.returncode}\n")
                        log_file.flush()
                except subprocess.TimeoutExpired as exc:
                    raise RuntimeError(f"Piper narration for scene {index + 1} timed out.") from exc
                if tts.returncode != 0 or not wav.is_file() or wav.stat().st_size < 1000:
                    detail = process_log.read_text(encoding="utf-8", errors="replace")[-2000:]
                    raise RuntimeError(f"Piper narration for scene {index + 1} failed: {detail}")
                audio_duration = _probe_duration(ffprobe, wav, process_log)
            else:
                store.checkpoint(jid, f"piper_scene_{scene_number:02d}", "complete",
                                 f"Reused validated Piper narration for scene {scene_number} ({audio_duration:.1f}s).")
            audio_duration = _probe_duration(ffprobe, wav, process_log)
            audio_durations.append(audio_duration)
            store.checkpoint(
                jid,
                f"piper_scene_{scene_number:02d}",
                "complete",
                f"Piper generated and FFprobe measured {audio_duration:.1f}s of narration for scene {scene_number}.",
            )
            # Fit the real animated shot to its measured narration duration.
            # The source is a Blender/Wan video, never a looped still image.
            scene_duration = audio_duration + 0.25
            clip = clips_dir / f"clip_{index + 1:02d}.mp4"
            source_video = generated_video_paths[index]
            clip_valid = not invalidate_render_cache and clip.is_file() and clip.stat().st_size > 50_000
            if clip_valid:
                try:
                    clip_duration = _probe_av_duration(ffprobe, clip, process_log)
                    clip_valid = abs(clip_duration - scene_duration) <= 1.0
                except RuntimeError:
                    clip_valid = False
            if not clip_valid:
                source_video = generated_video_paths[index]
                source_duration = _probe_video_duration(ffprobe, source_video, process_log)
                if source_duration <= 0:
                    raise RuntimeError(f"Animated source for scene {scene_number} has no measurable duration.")
                playback_scale = scene_duration / source_duration
                video_filter = (
                    f"setpts={playback_scale:.6f}*PTS,"
                    f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                    f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,fps=24,"
                    f"tpad=stop_mode=clone:stop_duration={scene_duration:.3f}"
                )
                store.checkpoint(jid, f"ffmpeg_scene_{scene_number:02d}", "running",
                                 f"Encoding missing or invalid synchronized scene clip {scene_number}/{total_scenes}.")
                _run(
                    [
                        ffmpeg, "-y", "-i", str(source_video), "-i", str(wav),
                        "-vf", video_filter, "-af", "apad", "-t", f"{scene_duration:.3f}",
                        "-map", "0:v:0", "-map", "1:a:0",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                        "-pix_fmt", "yuv420p", "-r", "24",
                        "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
                        "-movflags", "+faststart", str(clip),
                    ],
                    1800, f"FFmpeg animated shot and narration mux for scene {index + 1}", process_log,
                )
                clip_duration = _probe_av_duration(ffprobe, clip, process_log)
            else:
                store.checkpoint(jid, f"ffmpeg_scene_{scene_number:02d}", "complete",
                                 f"Reused validated scene clip {clip.name} ({clip_duration:.1f}s).")
            clip_paths.append(clip)
            store.checkpoint(
                jid,
                f"ffmpeg_scene_{scene_number:02d}",
                "complete",
                f"FFmpeg encoded scene {scene_number} into {clip.name} ({clip.stat().st_size:,} bytes).",
            )
            scene_progress = 55 + int(20 * (index + 1) / total_scenes)
            store.update(jid, stage="narration", progress=scene_progress)
            store.checkpoint(
                jid,
                activity_key,
                "complete",
                f"Finished voice track ({audio_duration:.1f}s) and synchronized animated scene clip for scene {scene_number} of {total_scenes}.",
            )

        duration_label = payload.get("duration_label")
        duration_bounds = {
            "60–90 seconds": (60, 90),
            "2–3 minutes": (120, 180),
            "3–5 minutes": (180, 300),
            "5–10 minutes": (300, 600),
            "Story-determined (90 seconds minimum)": (90, 3_600),
        }.get(duration_label)
        spoken_seconds = sum(audio_durations)
        _validate_spoken_duration(spoken_seconds, duration_bounds, duration_label)

        store.checkpoint(jid, "narration", "complete", f"Generated {len(scenes)} scene-aligned narration tracks ({spoken_seconds:.1f}s spoken audio).")
        current_stage = "assembly"
        store.update(jid, stage="assembly", progress=80)
        store.checkpoint(jid, "assembly", "running", f"FFmpeg is joining {len(clip_paths)} scene clips and synchronizing their audio into the final MP4.")
        concat_file = work / "clips.txt"
        concat_file.write_text(
            "".join("file '" + str(path.resolve()).replace("\\", "/").replace("'", r"'\''") + "'\n" for path in clip_paths),
            encoding="utf-8",
        )
        output = work / f"{jid}.mp4"
        _run(
            [
                ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                "-pix_fmt", "yuv420p", "-r", "24",
                "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
                "-movflags", "+faststart", str(output),
            ],
            3600,
            "Final MP4 assembly",
            process_log,
        )
        store.checkpoint(jid, "assembly", "complete", "Final MP4 assembly finished. FFprobe validation is next.")

        current_stage = "validation"
        store.update(jid, stage="validation", progress=96)
        store.checkpoint(jid, "validation", "running", "FFprobe is checking duration, resolution, frame rate, and audio/video streams.")
        metadata = _validate_mp4(ffprobe, output, (width, height), process_log)
        if duration_bounds:
            allowed_output_max = duration_bounds[1] + len(scenes) * 0.4
            if not duration_bounds[0] <= metadata["duration_seconds"] <= allowed_output_max:
                raise RuntimeError(
                    f"The final MP4 duration is {metadata['duration_seconds']:.1f}s, outside the requested "
                    f"{duration_label} range after scene transitions."
                )
        metadata["spoken_audio_seconds"] = round(spoken_seconds, 3)
        metadata["requested_duration"] = duration_label
        store.checkpoint(jid, "validation", "complete", json.dumps(metadata))
        if payload.get("plan") is not None:
            payload["render_metadata"] = metadata
            store.update_payload(jid, payload)
        store.checkpoint(jid, "completed", "complete", f"MP4 passed validation: {metadata['duration_seconds']:.1f}s, {metadata['width']}×{metadata['height']}, audio and video present.")
        store.update(
            jid,
            status="completed",
            stage="completed",
            progress=100,
            output_path=str(output.resolve()),
            error=None,
        )
    except Exception as exc:
        detail = str(exc)[:3000]
        try:
            latest = store.get(jid) or {}
            for checkpoint in latest.get("checkpoints", []):
                if checkpoint.get("status") == "running":
                    store.checkpoint(
                        jid,
                        str(checkpoint.get("stage") or current_stage),
                        "failed",
                        detail if checkpoint.get("stage") == current_stage else "Stopped because the production failed: " + detail,
                    )
        except Exception:
            pass
        store.checkpoint(jid, current_stage, "failed", detail)
        store.update(jid, status="failed", stage="failed", error=detail)


def run_job(jid: str, store: JobStore, cache=None):
    """Serialize productions to avoid competing Blender/Ollama workloads."""
    with _PIPELINE_LOCK:
        _run_job_locked(jid, store, cache)
