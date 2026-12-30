import unittest

from frameforge.storyboard_renderer import (
    normalize_storyboard,
    resolution_for_aspect_ratio,
)


class StoryboardRendererTests(unittest.TestCase):
    def test_fallback_scene_uses_project_narration_and_topic(self):
        scenes = normalize_storyboard({
            "title": "How airplane wings create lift",
            "narration": "A wing changes the airflow around it.",
        })
        self.assertEqual(len(scenes), 1)
        self.assertEqual(scenes[0]["narration"], "A wing changes the airflow around it.")
        self.assertEqual(scenes[0]["category"], "aircraft")

    def test_scene_text_is_bounded_and_normalized(self):
        scenes = normalize_storyboard({
            "storyboard": [{
                "scene": 1,
                "duration_seconds": 8,
                "narration": "  Explain   the flow. ",
                "visual_description": "  Airflow   over a wing. ",
            }],
        })
        self.assertEqual(scenes[0]["narration"], "Explain the flow.")
        self.assertEqual(scenes[0]["visual_description"], "Airflow over a wing.")
        self.assertEqual(scenes[0]["category"], "aircraft")
        self.assertTrue(scenes[0]["title"])

    def test_missing_scene_narration_is_rejected_for_multi_scene_plan(self):
        with self.assertRaisesRegex(ValueError, "has no narration"):
            normalize_storyboard({
                "narration": "This narration is not enough to assign to multiple scenes.",
                "storyboard": [
                    {"scene": 1, "visual_description": "First concept"},
                    {"scene": 2, "visual_description": "Second concept"},
                ],
            })

    def test_scene_count_is_bounded(self):
        with self.assertRaisesRegex(ValueError, "at most 24"):
            normalize_storyboard({
                "storyboard": [
                    {"scene": i, "narration": "Narration", "visual_description": "Diagram"}
                    for i in range(25)
                ],
            })

    def test_scene_duration_is_bounded(self):
        with self.assertRaisesRegex(ValueError, "duration must be between"):
            normalize_storyboard({
                "storyboard": [{
                    "scene": 1,
                    "duration_seconds": 181,
                    "narration": "Explain it.",
                    "visual_description": "A diagram.",
                }],
            })

    def test_supported_resolutions_match_selected_aspect_ratio(self):
        self.assertEqual(resolution_for_aspect_ratio("16:9"), (1280, 720))
        self.assertEqual(resolution_for_aspect_ratio("9:16"), (720, 1280))
        self.assertEqual(resolution_for_aspect_ratio("1:1"), (960, 960))
        self.assertEqual(resolution_for_aspect_ratio("unknown"), (1280, 720))


if __name__ == "__main__":
    unittest.main()
