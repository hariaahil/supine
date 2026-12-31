import io
import json
import os
import unittest
import urllib.error
from unittest.mock import patch

from frameforge.local_planner import _normalize_visual_plan, _ollama_chat, generate_production_plan, search_sources
from frameforge.story_continuity import default_story_bible


class LocalPlannerTests(unittest.TestCase):
    def test_missing_visual_plan_uses_safe_wan_defaults(self):
        visual_plan, used_fallback = _normalize_visual_plan(
            None,
            [{"scene": 1, "visual_description": "A seed begins to germinate."}],
            "wan22",
            "educational",
        )

        self.assertTrue(used_fallback)
        self.assertEqual(len(visual_plan), 1)
        self.assertEqual(visual_plan[0]["method"], "Wan 2.2 text-to-video shot")
        self.assertIn("Do not add unsupported facts", visual_plan[0]["accuracy_checks"][1])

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
        progress = []
        result = search_sources(
            "aircraft wing lift",
            progress_callback=lambda stage, status, detail: progress.append((stage, status, detail)),
        )
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["url"], "https://nasa.gov/lift")
        self.assertEqual(result[0]["snippet"], "Pressure and airflow")
        self.assertTrue(any(stage == "research_sources" and status == "complete" for stage, status, _ in progress))

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_local_plan_uses_only_returned_source_urls(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "NASA Lift", "href": "https://nasa.gov/lift", "body": "Wing airflow changes pressure."},
        ]
        long_narration = " ".join([
            "A wing changes the airflow around it and creates a pressure distribution that contributes to aerodynamic lift."
        ] * 12)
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
        progress = []
        plan = generate_production_plan(
            "aircraft wing lift",
            "16:9",
            "60–90 seconds",
            progress_callback=lambda stage, status, detail: progress.append((stage, status, detail)),
        )
        research_start = next(
            detail for stage, status, detail in progress
            if stage == "research_sources" and status == "running"
        )
        self.assertEqual(
            research_start,
            "Searching public source references for the requested topic and production brief.",
        )
        self.assertNotIn("Ramayana", research_start)
        planning_start = next(
            detail for stage, status, detail in progress
            if stage == "ollama_planning" and status == "running"
        )
        self.assertIn("topic-specific production brief", planning_start)
        self.assertNotIn("character-continuity", planning_start)
        planning_complete = next(
            detail for stage, status, detail in progress
            if stage == "ollama_planning" and status == "complete"
        )
        self.assertIn("educational claims", planning_complete)
        self.assertNotIn("character continuity", planning_complete)
        self.assertEqual(plan["planner"]["name"], "Ollama")
        self.assertEqual(plan["storyboard"][0]["category"], "aircraft")
        self.assertEqual(plan["storyboard"][0]["camera"], "Slow orbit")
        self.assertEqual(
            plan["fact_check"]["verified_claims"][0]["source_urls"],
            ["https://nasa.gov/lift"],
        )
        self.assertIn("Needs source verification: This uncited claim must not be verified.", plan["fact_check"]["open_questions"])
        self.assertIn("Only search excerpts were used", plan["research_notes"])
        self.assertGreaterEqual(plan["narration_word_count"], 194)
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
    def test_incomplete_visual_plan_is_filled_with_safe_scene_defaults(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "Source", "href": "https://example.org/source", "body": "This source contains a useful evidence excerpt."},
        ]
        sentence = "A seed absorbs water, the seed coat softens, and the embryo begins to grow as the first root pushes into the soil."
        scene_narration = " ".join([sentence] * 5)
        ollama_chat.return_value = json.dumps({
            "title": "A topic",
            "narration": scene_narration,
            "fact_check": {"verified_claims": [], "open_questions": []},
            "storyboard": [
                {"scene": 1, "duration_seconds": 4, "narration": scene_narration, "visual_description": "A seed begins germination."},
                {"scene": 2, "duration_seconds": 4, "narration": scene_narration, "visual_description": "The first root grows into the soil."},
            ],
            "visual_plan": [
                {"scene": 1, "method": "Diagram", "assets": [], "accuracy_checks": ["Match the narration."]},
            ],
        })

        plan = generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertTrue(plan["visual_plan_fallback"])
        self.assertEqual(len(plan["visual_plan"]), 2)
        self.assertEqual(plan["visual_plan"][0]["method"], "Diagram")
        self.assertEqual(plan["visual_plan"][1]["method"], "Procedural Blender 3D scene")
        self.assertTrue(plan["visual_plan"][1]["accuracy_checks"])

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
        ] * 13)
        ollama_chat.side_effect = [
            json.dumps(self._short_plan_document()),
            json.dumps({"scene_narration": ["wrong scene count", "extra scene"]}),
            json.dumps({"scene_narration": [revised_narration]}),
        ]

        plan = generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 3)
        self.assertIn("strict data-repair task", ollama_chat.call_args_list[2].args[0][1]["content"])
        self.assertGreaterEqual(plan["narration_word_count"], 194)
        self.assertLessEqual(plan["narration_word_count"], 291)
        self.assertEqual(plan["narration"], revised_narration)
        self.assertEqual(len(plan["storyboard"]), 1)
        self.assertEqual(plan["storyboard"][0]["camera"], "Slow orbit")
        self.assertEqual(
            plan["visual_plan"][0]["accuracy_checks"],
            ["Keep flow direction accurate."],
        )

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_three_scene_narration_prompt_requires_three_entries_and_repairs_truncated_response(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "Source", "href": "https://example.org/source", "body": "A source excerpt with enough useful information."},
        ]
        lines = [
            " ".join(["Air moves across the folded wing and changes the surrounding pressure distribution."] * 24),
            " ".join(["The paper airplane moves forward as airflow and its shape produce aerodynamic forces."] * 24),
            " ".join(["A stable glide depends on balance, wing shape, and the direction of the moving air."] * 24),
        ]
        document = self._short_plan_document()
        document["storyboard"] = [
            {
                "scene": index,
                "duration_seconds": 5,
                "narration": "This scene is too short.",
                "visual_description": f"Paper airplane scene {index}.",
                "camera": "Tracking shot",
                "motion": "The airplane glides forward",
                "transition": "Cut",
            }
            for index in range(1, 4)
        ]
        ollama_chat.side_effect = [
            json.dumps(document),
            json.dumps({"scene_narration": [lines[0], lines[1]]}),
            json.dumps({"scene_narration": lines}),
        ]

        plan = generate_production_plan("paper airplane flight", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 3)
        first_revision_prompt = ollama_chat.call_args_list[1].args[0][1]["content"]
        repair_prompt = ollama_chat.call_args_list[2].args[0][1]["content"]
        self.assertIn('"scene 3 narration"', first_revision_prompt)
        self.assertIn('"scene 3 narration"', repair_prompt)
        self.assertEqual(len(plan["storyboard"]), 3)
        self.assertEqual([scene["narration"] for scene in plan["storyboard"]], lines)
        self.assertGreaterEqual(plan["narration_word_count"], 194)
        self.assertLessEqual(plan["narration_word_count"], 291)

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_malformed_narration_correction_retries_once_then_reports_clear_error(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [
            {"title": "Source", "href": "https://example.org/source", "body": "A source excerpt with enough useful information."},
        ]
        ollama_chat.side_effect = [
            json.dumps(self._short_plan_document()),
            json.dumps({"scene_narration": ["only one line", "unexpected second line"]}),
            json.dumps({"scene_narration": ["still", "the wrong", "count"]}),
        ]

        with self.assertRaisesRegex(RuntimeError, "failed twice.*expected 1 complete scene lines"):
            generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 3)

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
        # Keep the fixture under the storyboard's 2,000-character scene limit
        # while exceeding the measured 185 WPM upper word-count bound.
        long_narration = " ".join([
            "Air flows; fuel burns; turbines spin."
        ] * 49)
        revised_narration = " ".join([
            "Air flows; fuel burns; turbines spin."
        ] * 34)
        document = self._short_plan_document()
        document["narration"] = long_narration
        document["storyboard"][0]["narration"] = long_narration
        ollama_chat.side_effect = [
            json.dumps(document),
            json.dumps({"scene_narration": [revised_narration]}),
        ]

        plan = generate_production_plan("a topic", "16:9", "60–90 seconds")

        self.assertEqual(ollama_chat.call_count, 2)
        self.assertGreaterEqual(plan["narration_word_count"], 194)
        self.assertLessEqual(plan["narration_word_count"], 291)
        self.assertEqual(plan["narration"], revised_narration)


    @patch("frameforge.local_planner.DDGS")
    def test_narrative_search_uses_valmiki_queries_and_fallback(self, ddgs_class):
        source = {
            "title": "Valmiki Ramayana text",
            "href": "https://example.org/valmiki-ramayana",
            "body": "A source excerpt describing the forest journey in the Ramayana.",
        }
        ddgs_class.return_value.text.side_effect = [[], [source]]
        result = search_sources("Rama Sita Lakshmana forest journey", production_mode="narrative")
        self.assertEqual(result[0]["url"], "https://example.org/valmiki-ramayana")
        calls = ddgs_class.return_value.text.call_args_list
        self.assertEqual(len(calls), 2)
        self.assertIn("Valmiki Ramayana", calls[0].kwargs["query"])
        self.assertEqual(calls[0].kwargs["region"], "wt-wt")
        self.assertNotIn("official technical explanation", calls[0].kwargs["query"])

    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.DDGS")
    def test_narrative_plan_creates_story_bible_and_scene_continuity(self, ddgs_class, ollama_chat):
        ddgs_class.return_value.text.return_value = [{
            "title": "Valmiki Ramayana source",
            "href": "https://example.org/ramayana",
            "body": "The Ramayana recounts Rama's exile with Sita and Lakshmana accompanying him.",
        }]
        narration = " ".join([
            "Rama walked along the forest path while Sita and Lakshmana continued beside him."
        ] * 16)
        document = {
            "title": "Rama, Sita and Lakshmana enter the forest",
            "narration": narration,
            "fact_check": {"verified_claims": [], "open_questions": ["Regional retellings may differ."]},
            "storyboard": [{
                "scene": 1,
                "duration_seconds": 75,
                "narration": narration,
                "visual_description": "Rama, Sita and Lakshmana walk together along a forest path.",
                "camera": "Wide tracking composition",
                "motion": "The trio walks in the same direction.",
                "transition": "Continue into the next shot",
                "characters": ["rama", "sita", "lakshmana"],
                "continuity": "Keep the same costumes, carried bows and relative positions.",
                "location": "Forest path",
                "time_of_day": "Morning",
            }],
            "visual_plan": [{
                "scene": 1,
                "method": "Stylized procedural Blender 3D epic scene",
                "assets": ["Rama", "Sita", "Lakshmana", "forest path"],
                "accuracy_checks": ["Use the locked character bible."],
            }],
            "story_bible": {
                "source_tradition": "Valmiki Ramayana-oriented retelling",
                "characters": [{"id": "rama", "costume_color": "#FFFFFF"}],
                "timeline": [{"event_id": "forest-entry", "summary": "The trio enters the forest.", "scene": 1}],
                "current_state": {
                    "chronology": "After leaving Ayodhya",
                    "location": "Forest path",
                    "time_of_day": "Morning",
                    "characters_present": ["rama", "sita", "lakshmana"],
                    "carried_props": {"rama": ["bow", "quiver"]},
                    "unresolved_actions": ["Continue along the path"],
                    "next_scene": "Continue the forest journey.",
                },
            },
        }
        ollama_chat.return_value = json.dumps(document)
        progress = []

        plan = generate_production_plan(
            "Ramayana: Rama, Sita and Lakshmana leave Ayodhya and continue into the forest",
            "16:9",
            "60–90 seconds",
            progress_callback=lambda stage, status, detail: progress.append((stage, status, detail)),
        )

        self.assertTrue(any(stage == "research_sources" and status == "complete" for stage, status, _ in progress))
        self.assertTrue(any(stage == "ollama_planning" and status == "running" for stage, status, _ in progress))
        self.assertTrue(any(stage == "ollama_planning" and status == "complete" for stage, status, _ in progress))
        self.assertTrue(any(stage == "script_storyboard" and status == "complete" for stage, status, _ in progress))
        self.assertEqual(plan["production_mode"], "narrative")
        self.assertEqual(plan["story_bible"]["universe"], "ramayana")
        self.assertEqual(len(plan["story_bible"]["characters"]), 5)
        self.assertEqual(plan["story_bible"]["timeline"][0]["event_id"], "forest-entry")
        self.assertEqual(plan["story_bible"]["current_state"]["location"], "Forest path")
        self.assertEqual(plan["storyboard"][0]["characters"], ["rama", "sita", "lakshmana"])
        self.assertEqual(plan["storyboard"][0]["render_mode"], "narrative")
        self.assertIn("character visual identities", ollama_chat.call_args.args[0][1]["content"].lower())


    @patch("frameforge.local_planner._ollama_chat")
    @patch("frameforge.local_planner.search_sources")
    def test_saved_ramayana_bible_forces_narrative_continuation(self, search, ollama_chat):
        search.return_value = [{
            "title": "Valmiki Ramayana source",
            "url": "https://example.org/ramayana",
            "snippet": "A source excerpt about the Ramayana forest journey.",
        }]
        narration = " ".join([
            "Rama, Sita and Lakshmana continue their journey along the quiet forest path."
        ] * 17)
        ollama_chat.return_value = json.dumps({
            "title": "The journey continues",
            "narration": narration,
            "fact_check": {"verified_claims": [], "open_questions": ["Some regional details vary."]},
            "storyboard": [{
                "scene": 1,
                "duration_seconds": 75,
                "narration": narration,
                "visual_description": "The same trio continue along the same forest path.",
                "characters": ["rama", "sita", "lakshmana"],
                "continuity": "Preserve their saved costumes, props and walking direction.",
                "location": "Forest path",
                "time_of_day": "Morning",
            }],
            "visual_plan": [{
                "scene": 1,
                "method": "Stylized procedural Blender 3D epic scene",
                "assets": ["Rama", "Sita", "Lakshmana", "forest path"],
                "accuracy_checks": ["Use the saved character bible."],
            }],
            "story_bible": {
                "timeline": [{
                    "event_id": "continuation",
                    "summary": "The trio continue the forest journey.",
                    "scene": 1,
                }],
                "current_state": {
                    "chronology": "Continuing after the previous clip",
                    "location": "Forest path",
                    "time_of_day": "Morning",
                    "characters_present": ["rama", "sita", "lakshmana"],
                    "carried_props": {"rama": ["bow", "quiver"]},
                    "unresolved_actions": ["Continue along the path"],
                    "next_scene": "Continue the forest journey.",
                },
            },
        })
        previous_bible = default_story_bible("Ramayana")

        plan = generate_production_plan(
            "Continue the next scene",
            "16:9",
            "60–90 seconds",
            story_bible=previous_bible,
        )

        self.assertEqual(plan["production_mode"], "narrative")
        self.assertEqual(plan["story_bible"]["universe"], "ramayana")
        self.assertEqual(plan["story_bible"]["characters"][0]["id"], "rama")
        self.assertEqual(plan["storyboard"][0]["render_mode"], "narrative")
        self.assertEqual(search.call_args.args[0], "Continue the next scene Ramayana")
        self.assertEqual(search.call_args.kwargs["production_mode"], "narrative")
        self.assertIn("Existing persistent story bible", ollama_chat.call_args.args[0][1]["content"])


if __name__ == "__main__":
    unittest.main()
