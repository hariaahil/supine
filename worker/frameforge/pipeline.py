"""Storyboard-driven local Blender -> Piper -> FFmpeg production pipeline."""
from __future__ import annotations

import json
import os
import subprocess
import threading
from pathlib import Path

from .job_store import JobStore
from .local_planner import generate_production_plan
from .storyboard_renderer import BLENDER_SCRIPT, blender_payload, normalize_storyboard, resolution_for_aspect_ratio
from .tooling import find_tool


_PIPELINE_LOCK = threading.Lock()


def _run(command: list[str], timeout: int, label: str) -> subprocess.CompletedProcess[str]:
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"{label} timed out after {timeout} seconds.") from exc
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "No diagnostic output.")[-3000:]
        raise RuntimeError(f"{label} failed: {detail}")
    return result


def _probe_duration(ffprobe: str, path: Path) -> float:
    result = _run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        45,
        f"Audio validation for {path.name}",
    )
    try:
        duration = float(json.loads(result.stdout)["format"]["duration"])
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"FFprobe could not determine the duration of {path.name}.") from exc
    if duration <= 0:
        raise RuntimeError(f"Generated audio {path.name} is empty.")
    return duration


def _validate_mp4(ffprobe: str, output: Path, expected_size: tuple[int, int]) -> dict:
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
    title = job["title"]
    current_stage = "preflight"
    work = store.root / "jobs" / jid
    work.mkdir(parents=True, exist_ok=True)

    try:
        store.update(jid, status="running", stage="preflight", progress=2, error=None)
        store.checkpoint(jid, "preflight", "running")

        blender = find_tool("blender")
        ffmpeg = find_tool("ffmpeg")
        ffprobe = find_tool("ffprobe")
        piper = find_tool("piper")
        missing = [name for name, path in (("blender", blender), ("ffmpeg", ffmpeg), ("ffprobe", ffprobe), ("piper", piper)) if not path]
        if missing:
            raise RuntimeError("Missing required open-source tools: " + ", ".join(missing) + ". Install them and restart the FrameForge worker.")

        model = os.environ.get("FRAMEFORGE_PIPER_MODEL")
        if not model or not Path(model).is_file():
            raise RuntimeError("Set FRAMEFORGE_PIPER_MODEL to a downloaded Piper voice .onnx model before production.")

        if payload.get("auto_plan") is True:
            current_stage = "local_research"
            ollama = find_tool("ollama")
            if not ollama:
                raise RuntimeError("Ollama is not installed or not available in PATH. Install Ollama, pull the configured local model, then restart FrameForge.")
            store.update(jid, stage="local_research", progress=5)
            store.checkpoint(jid, "local_research", "running", "Searching public web sources locally and planning with Ollama.")
            previous_story_bible = payload.get("story_bible")
            if not isinstance(previous_story_bible, dict) and payload.get("story_bible_id"):
                saved_bible = store.get_story_bible(str(payload["story_bible_id"]))
                if not saved_bible:
                    raise RuntimeError("The selected story bible no longer exists. Refresh saved stories and retry.")
                previous_story_bible = saved_bible["payload"]
            plan = generate_production_plan(
                topic=str(payload.get("topic", title)),
                aspect_ratio=str(payload.get("aspect_ratio", "16:9")),
                duration_label=str(payload.get("duration_label", "2–3 minutes")),
                story_bible=previous_story_bible if isinstance(previous_story_bible, dict) else None,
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
            store.update_payload(jid, payload)
            store.update(jid, title=title, stage="script_storyboard", progress=14)
            store.checkpoint(jid, "local_research", "complete", json.dumps({
                "model": plan["planner"]["model"],
                "sources": len(plan["sources"]),
                "scenes": len(plan["storyboard"]),
                "story_bible_id": payload.get("story_bible_id"),
                "story_characters": len((payload.get("story_bible") or {}).get("characters", [])),
            }))

        current_stage = "preflight"
        scenes = normalize_storyboard(payload)
        aspect_ratio = str(payload.get("aspect_ratio", "16:9"))
        width, height = resolution_for_aspect_ratio(aspect_ratio)
        store.checkpoint(jid, "preflight", "complete", json.dumps({
            "blender": blender, "ffmpeg": ffmpeg, "ffprobe": ffprobe, "piper": piper,
            "scene_count": len(scenes), "resolution": [width, height],
        }))

        current_stage = "scene_design"
        store.update(jid, stage="scene_design", progress=18 if payload.get("planner") else 10)
        store.checkpoint(jid, "scene_design", "running")
        scene_dir = work / "scenes"
        scene_dir.mkdir(parents=True, exist_ok=True)
        image_paths = [str((scene_dir / f"scene_{index + 1:02d}.png").resolve()) for index in range(len(scenes))]
        spec_path = work / "storyboard_render.json"
        spec_path.write_text(
            json.dumps(blender_payload(scenes, width, height, image_paths, payload.get("story_bible")), ensure_ascii=False),
            encoding="utf-8",
        )
        blender_script = work / "render_storyboard.py"
        blender_script.write_text(BLENDER_SCRIPT, encoding="utf-8")
        store.checkpoint(jid, "scene_design", "complete", str(spec_path))

        current_stage = "3d_render"
        store.update(jid, stage="3d_render", progress=25 if payload.get("planner") else 15)
        store.checkpoint(jid, "3d_render", "running")
        _run(
            [blender, "-b", "--python", str(blender_script), "--", str(spec_path)],
            7200,
            "Blender storyboard rendering",
        )
        missing_images = [path for path in image_paths if not Path(path).is_file()]
        if missing_images:
            raise RuntimeError("Blender did not produce every scene image: " + ", ".join(Path(path).name for path in missing_images))
        store.checkpoint(jid, "3d_render", "complete", f"Rendered {len(image_paths)} scene images at {width}x{height}.")
        current_stage = "narration"
        store.update(jid, stage="narration", progress=55)
        store.checkpoint(jid, "narration", "running")

        clips_dir = work / "clips"
        clips_dir.mkdir(parents=True, exist_ok=True)
        clip_paths: list[Path] = []
        audio_durations: list[float] = []
        total_scenes = len(scenes)
        for index, scene in enumerate(scenes):
            wav = work / f"narration_{index + 1:02d}.wav"
            try:
                tts = subprocess.run(
                    [piper, "--model", model, "--output_file", str(wav)],
                    input=scene["narration"],
                    text=True,
                    capture_output=True,
                    timeout=600,
                )
            except subprocess.TimeoutExpired as exc:
                raise RuntimeError(f"Piper narration for scene {index + 1} timed out.") from exc
            if tts.returncode != 0 or not wav.is_file() or wav.stat().st_size < 1000:
                detail = (tts.stderr or tts.stdout or "No diagnostic output.")[-2000:]
                raise RuntimeError(f"Piper narration for scene {index + 1} failed: {detail}")
            audio_duration = _probe_duration(ffprobe, wav)
            audio_durations.append(audio_duration)
            # The image loop is timed to the spoken audio. Do not stretch a short
            # narration to a model-invented scene duration with long silent padding.
            scene_duration = audio_duration + 0.25
            clip = clips_dir / f"clip_{index + 1:02d}.mp4"
            fade_start = max(0.0, scene_duration - 0.35)
            zoom = (
                f"zoompan=z='min(zoom+0.00035,1.055)':d=1:"
                f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
                f"s={width}x{height}:fps=24,"
                f"fade=t=in:st=0:d=0.25,fade=t=out:st={fade_start:.3f}:d=0.35"
            )
            _run(
                [
                    ffmpeg, "-y", "-loop", "1", "-framerate", "24", "-i", image_paths[index],
                    "-i", str(wav), "-t", f"{scene_duration:.3f}",
                    "-vf", zoom, "-af", "apad",
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                    "-pix_fmt", "yuv420p", "-r", "24",
                    "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
                    "-movflags", "+faststart", str(clip),
                ],
                1800,
                f"FFmpeg assembly for scene {index + 1}",
            )
            clip_paths.append(clip)
            scene_progress = 55 + int(20 * (index + 1) / total_scenes)
            store.update(jid, stage="narration", progress=scene_progress)

        duration_label = payload.get("duration_label")
        duration_bounds = {
            "60–90 seconds": (60, 90),
            "2–3 minutes": (120, 180),
            "3–5 minutes": (180, 300),
            "5–10 minutes": (300, 600),
        }.get(duration_label)
        spoken_seconds = sum(audio_durations)
        if duration_bounds and not duration_bounds[0] <= spoken_seconds <= duration_bounds[1]:
            raise RuntimeError(
                f"The generated voice track is {spoken_seconds:.1f} seconds, outside the requested "
                f"{duration_label} range ({duration_bounds[0]}–{duration_bounds[1]} seconds). "
                "The project and scene outputs were preserved; revise the narration and retry."
            )

        store.checkpoint(jid, "narration", "complete", f"Generated {len(scenes)} scene-aligned narration tracks ({spoken_seconds:.1f}s spoken audio).")
        current_stage = "assembly"
        store.update(jid, stage="assembly", progress=80)
        store.checkpoint(jid, "assembly", "running")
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
        )
        store.checkpoint(jid, "assembly", "complete", str(output))

        current_stage = "validation"
        store.update(jid, stage="validation", progress=96)
        store.checkpoint(jid, "validation", "running")
        metadata = _validate_mp4(ffprobe, output, (width, height))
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
        store.checkpoint(jid, current_stage, "failed", detail)
        store.update(jid, status="failed", stage="failed", error=detail)


def run_job(jid: str, store: JobStore, cache=None):
    """Serialize productions to avoid competing Blender/Ollama workloads."""
    with _PIPELINE_LOCK:
        _run_job_locked(jid, store, cache)
