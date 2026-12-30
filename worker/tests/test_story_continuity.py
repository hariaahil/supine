import unittest

from frameforge.story_continuity import (
    default_story_bible,
    detect_production_mode,
    detect_story_universe,
    normalize_story_bible,
    research_queries,
)


class StoryContinuityTests(unittest.TestCase):
    def test_ramayana_is_routed_to_narrative_mode(self):
        topic = "Create a cinematic Ramayana movie clip with Rama, Sita and Lakshmana"
        self.assertEqual(detect_production_mode(topic), "narrative")
        self.assertEqual(detect_story_universe(topic), "ramayana")

    def test_technical_explainer_keeps_educational_mode(self):
        self.assertEqual(
            detect_production_mode("How a turbofan engine generates thrust"),
            "educational",
        )

    def test_ramayana_searches_do_not_append_technical_explainer_terms(self):
        queries = research_queries("Rama, Sita and Lakshmana leave Ayodhya", "narrative")
        self.assertTrue(any("Valmiki Ramayana" in query for query in queries))
        self.assertFalse(any("official technical explanation" in query for query in queries))

    def test_technical_search_retains_original_query_and_fallback(self):
        queries = research_queries("aircraft wing lift", "educational")
        self.assertEqual(queries[0], "aircraft wing lift official technical explanation")
        self.assertEqual(queries[1], "aircraft wing lift")

    def test_default_ramayana_bible_locks_full_recurring_cast(self):
        bible = default_story_bible("Ramayana forest journey")
        self.assertIsNotNone(bible)
        ids = [item["id"] for item in bible["characters"]]
        self.assertEqual(ids, ["rama", "sita", "lakshmana", "hanuman", "ravana"])
        self.assertIn("visual_style", bible)
        self.assertTrue(bible["continuity_rules"])

    def test_existing_character_visual_identity_cannot_be_overwritten(self):
        previous = default_story_bible("Ramayana")
        rama = next(item for item in previous["characters"] if item["id"] == "rama")
        original_costume = rama["costume_color"]
        updated = normalize_story_bible({
            "characters": [{"id": "rama", "name": "Rama", "costume_color": "#FFFFFF"}],
            "timeline": [{"event_id": "forest-entry", "summary": "The trio enters the forest.", "scene": 1}],
            "current_state": {
                "chronology": "After leaving Ayodhya",
                "location": "Forest path",
                "time_of_day": "Morning",
                "characters_present": ["rama", "sita", "lakshmana"],
                "carried_props": {"rama": ["bow", "quiver"]},
                "unresolved_actions": ["Continue along the forest path"],
                "next_scene": "Continue the journey.",
            },
        }, "Ramayana", previous)
        rama_after = next(item for item in updated["characters"] if item["id"] == "rama")
        self.assertEqual(rama_after["costume_color"], original_costume)
        self.assertEqual(updated["timeline"][0]["event_id"], "forest-entry")
        self.assertEqual(updated["current_state"]["location"], "Forest path")

    def test_story_timeline_survives_continuation_merge(self):
        first = normalize_story_bible({
            "timeline": [{"event_id": "departure", "summary": "The group leaves the city.", "scene": 1}],
            "current_state": {"location": "Forest path", "next_scene": "Meet the next forest event."},
        }, "Ramayana")
        second = normalize_story_bible({
            "timeline": [{"event_id": "meeting", "summary": "The group meets a sage.", "scene": 1}],
            "current_state": {"location": "Forest hermitage", "next_scene": "Continue the journey."},
        }, "Ramayana", first)
        self.assertEqual(
            [item["event_id"] for item in second["timeline"]],
            ["departure", "meeting"],
        )
        self.assertEqual(second["current_state"]["location"], "Forest hermitage")


if __name__ == "__main__":
    unittest.main()
