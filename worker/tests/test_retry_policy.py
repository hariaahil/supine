import unittest

from frameforge.server import retry_payload_for_failed_job


class RetryPolicyTests(unittest.TestCase):
    def test_short_audio_failure_replans_from_saved_topic(self):
        existing = {
            "title": "Paper airplane",
            "error": (
                "The generated voice track is 74.6 seconds, outside the requested "
                "Story-determined (90 seconds minimum) range (90–3600 seconds)."
            ),
            "payload": {
                "topic": "How a simple paper airplane flies",
                "auto_plan": False,
                "duration_label": "Story-determined (90 seconds minimum)",
                "story_bible_id": "story-1",
            },
        }

        payload, replanned = retry_payload_for_failed_job(existing)

        self.assertTrue(replanned)
        self.assertTrue(payload["auto_plan"])
        self.assertEqual(payload["topic"], "How a simple paper airplane flies")
        self.assertEqual(payload["story_bible_id"], "story-1")
        self.assertFalse(existing["payload"]["auto_plan"])

    def test_other_failures_reuse_saved_production_plan(self):
        existing = {
            "error": "Blender executable was not found.",
            "payload": {"topic": "Paper airplane", "auto_plan": False},
        }

        payload, replanned = retry_payload_for_failed_job(existing)

        self.assertFalse(replanned)
        self.assertFalse(payload["auto_plan"])

    def test_short_audio_failure_without_topic_is_rejected(self):
        existing = {
            "error": "The generated voice track is 74.6 seconds, outside the requested range.",
            "payload": {"auto_plan": False},
        }

        with self.assertRaisesRegex(ValueError, "no saved topic"):
            retry_payload_for_failed_job(existing)


if __name__ == "__main__":
    unittest.main()
