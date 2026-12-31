import json
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

from frameforge.pipeline import _probe_duration, _probe_video_duration, _run_blender_with_progress, _validate_mp4
from frameforge.local_planner import validate_narration_duration


class PipelineValidationTests(unittest.TestCase):
    def test_story_determined_short_narration_is_rejected_before_blender(self):
        narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 15)
        with self.assertRaisesRegex(RuntimeError, "approximately 73.0s.*below the 90s minimum"):
            validate_narration_duration(narration, "Story-determined (90 seconds minimum)")

    def test_story_determined_narration_with_safety_margin_passes_preflight(self):
        narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 20)
        self.assertGreaterEqual(
            validate_narration_duration(narration, "Story-determined (90 seconds minimum)"),
            94.5,
        )

    def test_short_format_keeps_its_60_second_minimum(self):
        narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 15)
        self.assertGreaterEqual(
            validate_narration_duration(narration, "60–90 seconds"),
            63.0,
        )

    def test_final_mp4_requires_video_and_audio_streams_and_expected_dimensions(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "render.mp4"
            output.write_bytes(b"x" * 60_000)
            metadata = {
                "format": {"duration": "12.5"},
                "streams": [
                    {"codec_type": "video", "width": 1280, "height": 720, "avg_frame_rate": "24/1"},
                    {"codec_type": "audio"},
                ],
            }
            mocked = CompletedProcess(args=[], returncode=0, stdout=json.dumps(metadata), stderr="")
            with patch("frameforge.pipeline._run", return_value=mocked):
                result = _validate_mp4("ffprobe", output, (1280, 720))
            self.assertEqual(result["duration_seconds"], 12.5)
            self.assertEqual(result["width"], 1280)
            self.assertTrue(result["has_audio"])
            self.assertTrue(result["has_video"])

    def test_final_mp4_rejects_missing_audio_stream(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "render.mp4"
            output.write_bytes(b"x" * 60_000)
            metadata = {
                "format": {"duration": "12.5"},
                "streams": [{"codec_type": "video", "width": 1280, "height": 720}],
            }
            mocked = CompletedProcess(args=[], returncode=0, stdout=json.dumps(metadata), stderr="")
            with patch("frameforge.pipeline._run", return_value=mocked):
                with self.assertRaisesRegex(RuntimeError, "both video and audio"):
                    _validate_mp4("ffprobe", output, (1280, 720))

    def test_blender_scene_progress_is_persisted_as_checkpoints(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            progress_file = root / "blender-progress.json"
            progress_file.write_text(json.dumps({
                "completed": 1,
                "total": 2,
                "scene_title": "Forest path",
                "status": "complete",
            }), encoding="utf-8")
            fake_process = type("FakeProcess", (), {})()
            poll_values = iter([None, 0, 0])
            fake_process.poll = lambda: next(poll_values)
            fake_process.returncode = 0
            fake_process.kill = lambda: None
            fake_process.wait = lambda: 0
            checkpoints = []
            updates = []

            class FakeStore:
                def checkpoint(self, job_id, stage, status, detail=""):
                    checkpoints.append((stage, status, detail))

                def update(self, job_id, **fields):
                    updates.append(fields)

            with patch("frameforge.pipeline.subprocess.Popen", return_value=fake_process), patch("frameforge.pipeline.time.sleep"):
                _run_blender_with_progress(
                    ["blender", "-b"],
                    30,
                    root / "blender.log",
                    progress_file,
                    "job-1",
                    [{"title": "Forest path"}, {"title": "Forest clearing"}],
                    FakeStore(),
                )
            self.assertIn(("blender_scene_01", "complete", "Rendered scene 1 of 2: Forest path."), checkpoints)
            self.assertIn({"stage": "3d_render", "progress": 37}, updates)

    def test_video_probe_requires_valid_video_stream(self):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "shot.mp4"
            video.write_bytes(b"video")
            metadata = {
                "format": {"duration": "4.25"},
                "streams": [{"codec_type": "video"}],
            }
            mocked = CompletedProcess(args=[], returncode=0, stdout=json.dumps(metadata), stderr="")
            with patch("frameforge.pipeline._run", return_value=mocked):
                self.assertEqual(_probe_video_duration("ffprobe", video), 4.25)

    def test_video_probe_rejects_audio_only_file(self):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "shot.mp4"
            video.write_bytes(b"audio")
            metadata = {
                "format": {"duration": "4.25"},
                "streams": [{"codec_type": "audio"}],
            }
            mocked = CompletedProcess(args=[], returncode=0, stdout=json.dumps(metadata), stderr="")
            with patch("frameforge.pipeline._run", return_value=mocked):
                with self.assertRaisesRegex(RuntimeError, "valid video stream"):
                    _probe_video_duration("ffprobe", video)

    def test_audio_probe_reads_positive_duration(self):
        with tempfile.TemporaryDirectory() as directory:
            wav = Path(directory) / "voice.wav"
            wav.write_bytes(b"audio")
            mocked = CompletedProcess(
                args=[], returncode=0, stdout=json.dumps({"format": {"duration": "3.75"}}), stderr=""
            )
            with patch("frameforge.pipeline._run", return_value=mocked):
                self.assertEqual(_probe_duration("ffprobe", wav), 3.75)


if __name__ == "__main__":
    unittest.main()
