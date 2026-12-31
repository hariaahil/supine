import unittest

from frameforge.storyboard_renderer import (
    BLENDER_SCRIPT,
    MAX_SCENES,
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

    def test_paper_airplane_gets_a_dedicated_3d_subject(self):
        scenes = normalize_storyboard({
            "storyboard": [{
                "title": "How to fold a paper airplane",
                "narration": "Fold the paper into a dart and test its glide.",
                "visual_description": "A paper airplane is folded and launched.",
                "motion": "The paper airplane is thrown and glides through the air.",
            }],
        })
        self.assertEqual(scenes[0]["category"], "paper_airplane")

    def test_wing_camber_gets_a_dedicated_airfoil_subject(self):
        scenes = normalize_storyboard({
            "storyboard": [{
                "title": "How wing camber creates lift",
                "narration": "The cambered wing changes the surrounding airflow.",
                "visual_description": "A wing cross-section shows its curved airfoil profile.",
            }],
        })
        self.assertEqual(scenes[0]["category"], "airfoil")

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
        with self.assertRaisesRegex(ValueError, f"at most {MAX_SCENES}"):
            normalize_storyboard({
                "storyboard": [
                    {"scene": i, "narration": "Narration", "visual_description": "Diagram"}
                    for i in range(MAX_SCENES + 1)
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


    def test_narrative_scene_retains_character_ids_and_continuity(self):
        bible = {
            "characters": [
                {"id": "rama", "name": "Rama"},
                {"id": "sita", "name": "Sita"},
                {"id": "lakshmana", "name": "Lakshmana"},
            ],
        }
        scenes = normalize_storyboard({
            "production_mode": "narrative",
            "story_bible": bible,
            "storyboard": [{
                "scene": 1,
                "narration": "The three continue along the forest path.",
                "visual_description": "Rama, Sita and Lakshmana walking together.",
                "characters": ["rama", "sita", "lakshmana", "unknown character"],
                "continuity": "Keep the same costumes and carry the prior walking direction.",
                "location": "Forest path",
                "time_of_day": "Morning",
            }],
        })
        self.assertEqual(scenes[0]["characters"], ["rama", "sita", "lakshmana", "unknowncharacter"])
        self.assertEqual(scenes[0]["continuity"], "Keep the same costumes and carry the prior walking direction.")
        self.assertEqual(scenes[0]["location"], "Forest path")
        self.assertEqual(scenes[0]["render_mode"], "narrative")
        self.assertEqual(scenes[0]["category"], "epic")

    def test_blender_payload_includes_the_locked_story_bible(self):
        from frameforge.storyboard_renderer import blender_payload

        bible = {"universe": "ramayana", "characters": [{"id": "rama"}]}
        scene = {
            "scene": 1, "title": "Forest", "narration": "Continue.",
            "visual_description": "Forest", "duration_seconds": 5,
            "camera": "Wide", "motion": "Slow", "transition": "Cut",
            "characters": ["rama"], "continuity": "Same costume",
            "location": "Forest", "time_of_day": "Morning",
            "render_mode": "narrative", "category": "epic",
        }
        payload = blender_payload([scene], 1280, 720, ["scene.png"], bible, "progress.json", ["scene.mp4"])
        self.assertEqual(payload["story_bible"], bible)
        self.assertEqual(payload["progress_path"], "progress.json")
        self.assertEqual(payload["scenes"][0]["characters"], ["rama"])
        self.assertEqual(payload["scenes"][0]["video_path"], "scene.mp4")


    def test_embedded_blender_script_compiles(self):
        compile(BLENDER_SCRIPT, "frameforge_storyboard_renderer.py", "exec")
        self.assertIn("keyframe_insert", BLENDER_SCRIPT)
        self.assertIn("bpy.ops.render.render(animation=True)", BLENDER_SCRIPT)
        self.assertIn('scene.render.image_settings.file_format = "PNG"', BLENDER_SCRIPT)
        self.assertIn('frame_prefix = str(Path(video_path).with_suffix("")) + "_frame_"', BLENDER_SCRIPT)
        self.assertNotIn('file_format = "FFMPEG"', BLENDER_SCRIPT)
        self.assertIn('item.get("video_path")', BLENDER_SCRIPT)


    def test_scene_keeps_character_blocking_and_action_end_state(self):
        scenes = normalize_storyboard({
            "production_mode": "narrative",
            "storyboard": [{
                "scene": 1,
                "narration": "The trio stops beside the stream.",
                "visual_description": "Rama, Sita and Lakshmana pause at a forest stream.",
                "characters": ["rama", "sita", "lakshmana"],
                "character_positions": {
                    "rama": "left foreground",
                    "sita": "center",
                    "lakshmana": "right foreground",
                },
                "action_end_state": "The trio is stationary and faces the stream.",
            }],
        })
        self.assertEqual(scenes[0]["character_positions"]["rama"], "left foreground")
        self.assertEqual(scenes[0]["action_end_state"], "The trio is stationary and faces the stream.")


if __name__ == "__main__":
    unittest.main()
