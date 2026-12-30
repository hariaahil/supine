from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from frameforge.movie_engine import (
    ComfyUIClient,
    ComfyUIError,
    _loopback_url,
    _replace_tokens,
    comfyui_status,
    build_cinematic_shot_prompt,
    stable_shot_seed,
)


class ComfyUIEngineTests(unittest.TestCase):
    def test_only_loopback_comfyui_is_accepted(self):
        self.assertEqual(_loopback_url("http://127.0.0.1:8188/"), "http://127.0.0.1:8188")
        with self.assertRaises(ValueError):
            _loopback_url("https://example.com")
        with self.assertRaises(ValueError):
            _loopback_url("http://192.168.1.20:8188")

    def test_workflow_tokens_are_replaced_recursively(self):
        workflow = {
            "1": {"inputs": {"text": "__FRAMEFORGE_PROMPT__"}},
            "2": {"inputs": {"text": "__FRAMEFORGE_NEGATIVE_PROMPT__"}},
            "3": {"inputs": {"seed": "__FRAMEFORGE_SEED__"}},
        }
        result = _replace_tokens(workflow, {
            "__FRAMEFORGE_PROMPT__": "A cinematic sunrise",
            "__FRAMEFORGE_NEGATIVE_PROMPT__": "blurry",
            "__FRAMEFORGE_SEED__": 42,
        })
        self.assertEqual(result["1"]["inputs"]["text"], "A cinematic sunrise")
        self.assertEqual(result["2"]["inputs"]["text"], "blurry")
        self.assertEqual(result["3"]["inputs"]["seed"], 42)

    def test_workflow_must_be_api_format_json_object(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "workflow.json"
            path.write_text('[]', encoding="utf-8")
            with self.assertRaises(ComfyUIError):
                ComfyUIClient.load_workflow(path)

    def test_queue_workflow_returns_prompt_id(self):
        client = ComfyUIClient()
        with patch("frameforge.movie_engine._request_json", return_value={"prompt_id": "abc_123"}) as request:
            prompt_id = client.queue_workflow({"1": {"inputs": {"text": "__FRAMEFORGE_PROMPT__"}}}, "A castle")
        self.assertEqual(prompt_id, "abc_123")
        self.assertEqual(request.call_args.args[1]["prompt"]["1"]["inputs"]["text"], "A castle")

    def test_queue_workflow_rejects_empty_prompt(self):
        with self.assertRaises(ValueError):
            ComfyUIClient().queue_workflow({"1": {}}, " ")

    def test_history_collects_video_outputs(self):
        client = ComfyUIClient()
        history = {
            "p1": {
                "status": {"completed": True, "status_str": "success"},
                "outputs": {
                    "91": {"videos": [{"filename": "shot_001.mp4", "subfolder": "frameforge", "type": "output"}]}
                },
            }
        }
        with patch("frameforge.movie_engine._request_json", return_value=history):
            outputs = client.wait_for_outputs("p1", timeout=1, poll_interval=0.01)
        self.assertEqual(outputs[0]["filename"], "shot_001.mp4")

    def test_history_reports_completed_without_media(self):
        client = ComfyUIClient()
        history = {"p1": {"status": {"completed": True}, "outputs": {}}}
        with patch("frameforge.movie_engine._request_json", return_value=history):
            with self.assertRaises(ComfyUIError):
                client.wait_for_outputs("p1", timeout=1, poll_interval=0.01)

    def test_output_path_traversal_is_rejected(self):
        with self.assertRaises(ValueError):
            ComfyUIClient().download_output(
                {"filename": "shot.mp4", "subfolder": "../outside", "type": "output"},
                Path(tempfile.gettempdir()) / "shot.mp4",
            )
        with self.assertRaises(ValueError):
            ComfyUIClient().download_output(
                {"filename": "shot.mp4", "subfolder": r"..\\outside", "type": "output"},
                Path(tempfile.gettempdir()) / "shot.mp4",
            )

    def test_shot_seed_is_stable_for_retries_and_unique_per_scene(self):
        first = stable_shot_seed("job-1", 1)
        self.assertEqual(first, stable_shot_seed("job-1", 1))
        self.assertNotEqual(first, stable_shot_seed("job-1", 2))
        self.assertNotEqual(first, stable_shot_seed("job-2", 1))

    def test_cinematic_prompt_includes_scene_and_locked_character_details(self):
        prompt = build_cinematic_shot_prompt(
            {
                "visual_description": "A warrior enters a forest clearing.",
                "camera": "Wide tracking shot",
                "motion": "Leaves move in the wind",
                "continuity": "The bow remains in his left hand.",
                "characters": ["hero"],
            },
            {
                "characters": [{
                    "id": "hero",
                    "name": "Arin",
                    "costume": "blue cloak",
                    "distinctive_features": "silver scar",
                }]
            },
        )
        self.assertIn("photorealistic", prompt)
        self.assertIn("blue cloak", prompt)
        self.assertIn("silver scar", prompt)
        self.assertIn("Wide tracking shot", prompt)

    def test_cinematic_prompt_requires_visual_description(self):
        with self.assertRaises(ValueError):
            build_cinematic_shot_prompt({})

    def test_status_is_safe_when_comfyui_is_not_running(self):
        with patch("frameforge.movie_engine.ComfyUIClient.status", side_effect=ComfyUIError("offline")):
            status = comfyui_status()
        self.assertFalse(status["available"])
        self.assertIn("wan22_model", status)


if __name__ == "__main__":
    unittest.main()
