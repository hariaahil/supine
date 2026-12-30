import io
import json
import os
import unittest
import urllib.error
from unittest.mock import patch

from frameforge.local_planner import _ollama_chat, generate_production_plan, search_sources


class LocalPlannerTests(unittest.TestCase):
    @patch("frameforge.local_planner.urllib.request.urlopen")
    def test_ollama_chat_uses_rtx_3060_memory_safe_defaults(self, urlopen):
        response = urlopen.return_value.__enter__.return_value
        response.read.return_value = json.dumps({
            "message": {"content": json.dumps({"ok": True})}
        }).encode("utf-8")

        with patch.dict("os.environ", {}, clear=False):
            for name in (
                "FRAMEFORGE_OLLAMA_NUM_CTX",
                "FRAMEFORGE_OLLAMA_NUM_GPU",
                "FRAMEFORGE_OLLAMA_NUM_BATCH",
            ):
                os.environ.pop(name, None)
            result = _ollama_chat([{"role": "user", "content": "test"}])

        request = urlopen.call_args.args[0]
        payload = json.loads(request.data.decode("utf-8"))
        self.assertEqual(result, json.dumps({"ok": True}))
        self.assertEqual(payload["options"]["num_ctx"], 4096)
        self.assertEqual(payload["options"]["num_gpu"], 20)
        self.assertEqual(payload["options"]["num_batch"], 128)

    @patch("frameforge.local_planner.urllib.request.urlopen")
    def test_ollama_chat_reports_server_http_errors(self, urlopen):
        urlopen.side_effect = urllib.error.HTTPError(
            "http://127.0.0.1:11434/api/chat",
            500,
            "Internal Server Error",
            {},
            io.BytesIO(b'{"error":"CUDA allocation failed"}'),
        )
        with self.assertRaisesRegex(RuntimeError, "HTTP 500.*CUDA allocation failed"):
            _ollama_chat([{"role": "user", "content": "test"}])

    @patch("frameforge.local_planner.DDGS")
    def test_search_sources_normalizes_and_deduplicates_urls(self, ddgs_class):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Wing Lift", "href": "https://nasa.gov/lift", "body": "Pressure and airflow"},
            {"title": "Duplicate", "href": "https://nasa.gov/lift", "body": "Same URL"},
            {"title": "Bad URL", "href": "javascript:alert(1)", "body": "Ignore"},
        ]
        result = search_sources("aircraft wing lift")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["url"], "https://nasa.gov/lift")
        self.assertEqual(result[0]["snippet"], "Pressure and airflow")

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_local_plan_uses_only_returned_source_urls(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Lift", "href": "https://nasa.gov/lift", "body": "Wing airflow changes pressure."},
        ]
        long_narration = " ".join([
            "A wing changes the airflow around it and creates a pressure distribution that contributes to aerodynamic lift."
        ] * 10)
        document = {
            "title": "How wings create lift",
            "narration": long_narration,
            "fact_check": {
                "verified_claims": [
                    {
                        "claim": "The wing changes airflow.",
                        "source_urls": ["https://nasa.gov/lift", "https://fake.example/claim"],
                        "evidence_quote": "Wing airflow changes pressure.",
                        "caveat": "Conceptual explanation.",
                    },
                    {"claim": "This uncited claim must not be verified.", "source_urls": [], "caveat": ""},
                ],
                "open_questions": ["Exact force distribution depends on wing design."],
            },
            "storyboard": [{
                "scene": 1,
                "duration_seconds": 75,
                "narration": long_narration,
                "visual_description": "Airflow around a conceptual wing model.",
                "camera": "Slow orbit",
                "motion": "Flow markers move around the wing",
                "transition": "Soft fade",
            }],
            "visual_plan": [{
                "scene": 1,
                "method": "Conceptual Blender 3D",
                "assets": ["wing"],
                "accuracy_checks": ["Do not imply a CFD simulation."],
            }],
        }
        ollama_chat.return_value = json.dumps(document)
        plan = generate_production_plan("aircraft wing lift", "16:9", "60–90 seconds")
        self.assertEqual(plan["planner"]["name"], "Ollama")
        self.assertEqual(plan["storyboard"][0]["category"], "aircraft")
        self.assertEqual(plan["storyboard"][0]["camera"], "Slow orbit")
        self.assertEqual(
            plan["fact_check"]["verified_claims"][0]["source_urls"],
            ["https://nasa.gov/lift"],
        )
        self.assertIn("Needs source verification: This uncited claim must not be verified.", plan["fact_check"]["open_questions"])
        self.assertIn("Only search excerpts were used", plan["research_notes"])
        self.assertGreaterEqual(plan["narration_word_count"], 117)
        self.assertGreater(plan["estimated_narration_seconds"], 60)
        self.assertEqual(plan["narration"], long_narration)

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_no_search_results_do_not_fabricate_a_plan(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = []
        with self.assertRaisesRegex(RuntimeError, "found no source results"):
            generate_production_plan("topic without search evidence", "16:9", "2–3 minutes")
        ollama_chat.assert_not_called()

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_incomplete_visual_plan_is_rejected(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "Source", "href": "https://example.org/source", "body": "This source contains a useful evidence excerpt."},
        ]
        ollama_chat.return_value = json.dumps({
            "title": "A topic",
            "narration": "One narration.",
            "fact_check": {"verified_claims": [], "open_questions": []},
            "storyboard": [
                {"scene": 1, "duration_seconds": 4, "narration": "One.", "visual_description": "First diagram."},
                {"scene": 2, "duration_seconds": 4, "narration": "Two.", "visual_description": "Second diagram."},
            ],
            "visual_plan": [
                {"scene": 1, "method": "Diagram", "assets": [], "accuracy_checks": []},
            ],
        })
        with self.assertRaisesRegex(RuntimeError, "incomplete visual plan"):
            generate_production_plan("a topic", "16:9", "60–90 seconds")

    def _short_plan_document(self):
        return {
            "title": "A topic",
            "narration": "This narration is too short.",
            "fact_check": {"verified_claims": [], "open_questions": []},
            "storyboard": [{
                "scene": 1,
                "duration_seconds": 75,
                "narration": "This narration is too short.",
                "visual_description": "First diagram.",
                "camera": "Slow orbit",
                "motion": "Airflow markers move forward",
                "transition": "Soft fade",
            }],
            "visual_plan": [{
                "scene": 1,
                "method": "Diagram",
                "assets": [],
                "accuracy_checks": ["Keep flow direction accurate."],
            }],
        }

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_underlength_script_is_revised_to_requested_duration(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Lift", "href": "https://nasa.gov/lift", "body": "Wing airflow changes pressure."},
        ]
        revised_narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 11)
        ollama_chat.side_effect = [
            json.dumps(self._short_plan_document()),
            json.dumps({"scene_narration": [revised_narration]}),
        ]

        plan = generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 2)
        self.assertGreaterEqual(plan["narration_word_count"], 117)
        self.assertLessEqual(plan["narration_word_count"], 205)
        self.assertEqual(plan["narration"], revised_narration)
        self.assertEqual(len(plan["storyboard"]), 1)
        self.assertEqual(plan["storyboard"][0]["camera"], "Slow orbit")
        self.assertEqual(
            plan["visual_plan"][0]["accuracy_checks"],
            ["Keep flow direction accurate."],
        )

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_underlength_script_fails_after_bounded_revisions(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Lift", "href": "https://nasa.gov/lift", "body": "Wing airflow changes pressure."},
        ]
        still_short = "The engine draws air inward."
        ollama_chat.side_effect = [
            json.dumps(self._short_plan_document()),
            json.dumps({"scene_narration": [still_short]}),
            json.dumps({"scene_narration": [still_short]}),
        ]

        with self.assertRaisesRegex(RuntimeError, "after 2 correction attempts"):
            generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 3)

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_overlength_script_is_revised_to_requested_duration(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Lift", "href": "https://nasa.gov/lift", "body": "Wing airflow changes pressure."},
        ]
        long_narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 18)
        revised_narration = " ".join([
            "The engine draws air inward, compresses it, and releases energy through carefully controlled exhaust flow."
        ] * 11)
        document = self._short_plan_document()
        document["narration"] = long_narration
        document["storyboard"][0]["narration"] = long_narration
        ollama_chat.side_effect = [
            json.dumps(document),
            json.dumps({"scene_narration": [revised_narration]}),
        ]

        plan = generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 2)
        self.assertGreaterEqual(plan["narration_word_count"], 117)
        self.assertLessEqual(plan["narration_word_count"], 205)
        self.assertEqual(plan["narration"], revised_narration)


if __name__ == "__main__":
    unittest.main()
