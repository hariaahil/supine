from __future__ import annotations

import unittest

from frameforge.storyboard_renderer import MAX_SCENES, normalize_storyboard
from frameforge.local_planner import DURATION_SECONDS


class LongFormStoryboardTests(unittest.TestCase):
    def test_more_than_24_scenes_are_supported(self):
        storyboard = [
            {
                "title": f"Scene {index}",
                "narration": f"This is narration for scene {index}.",
                "visual_description": f"A cinematic shot for scene {index}.",
                "duration_seconds": 8,
            }
            for index in range(1, 26)
        ]
        result = normalize_storyboard({"storyboard": storyboard, "production_mode": "narrative"})
        self.assertEqual(len(result), 25)
        self.assertEqual(result[-1]["scene"], 25)

    def test_story_determined_duration_has_90_second_minimum(self):
        target, minimum, maximum = DURATION_SECONDS["Story-determined (90 seconds minimum)"]
        self.assertGreaterEqual(minimum, 90)
        self.assertGreaterEqual(target, minimum)
        self.assertGreater(maximum, target)

    def test_configured_scene_limit_is_respected(self):
        storyboard = [
            {"narration": "Narration.", "visual_description": "A shot."}
            for _ in range(MAX_SCENES + 1)
        ]
        with self.assertRaises(ValueError):
            normalize_storyboard({"storyboard": storyboard})


if __name__ == "__main__":
    unittest.main()
