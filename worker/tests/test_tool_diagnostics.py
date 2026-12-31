import json
import unittest
from unittest.mock import patch

from frameforge.tooling import test_tool


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return self.payload


class ToolDiagnosticsTests(unittest.TestCase):
    def test_unknown_tool_is_rejected(self):
        with self.assertRaises(ValueError):
            test_tool("shell")

    def test_missing_executable_reports_failure_without_running(self):
        with patch("frameforge.tooling.find_tool", return_value=None):
            result = test_tool("blender")
        self.assertFalse(result["success"])
        self.assertIn("not found", result["detail"])

    def test_ollama_test_checks_model_and_runs_real_inference_request(self):
        responses = [
            FakeResponse({"models": [{"name": "qwen2.5:7b"}]}),
            FakeResponse({"response": "FrameForge Ollama inference test passed."}),
        ]
        with patch("frameforge.tooling.find_tool", return_value="ollama"), patch(
            "frameforge.tooling.urllib.request.urlopen", side_effect=responses
        ) as urlopen:
            result = test_tool("ollama")
        self.assertTrue(result["success"])
        self.assertIn("qwen2.5:7b", result["detail"])
        self.assertEqual(urlopen.call_count, 2)
        self.assertEqual(urlopen.call_args_list[1].args[0].full_url, "http://127.0.0.1:11434/api/generate")

    def test_ollama_reports_missing_configured_model(self):
        with patch("frameforge.tooling.find_tool", return_value="ollama"), patch(
            "frameforge.tooling.urllib.request.urlopen",
            return_value=FakeResponse({"models": [{"name": "other:latest"}]}),
        ):
            result = test_tool("ollama")
        self.assertFalse(result["success"])
        self.assertIn("qwen2.5:7b", result["detail"])

    def test_piper_requires_existing_voice_model(self):
        with patch("frameforge.tooling.find_tool", return_value="piper"), patch.dict(
            "os.environ", {"FRAMEFORGE_PIPER_MODEL": ""}
        ):
            result = test_tool("piper")
        self.assertFalse(result["success"])
        self.assertIn("FRAMEFORGE_PIPER_MODEL", result["detail"])


if __name__ == "__main__":
    unittest.main()
