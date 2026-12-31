import tempfile
import unittest
from pathlib import Path

from frameforge.job_store import JobStore


class JobStoreTests(unittest.TestCase):
    def test_job_and_checkpoint_survive_reopen(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Aircraft", {"narration": "test"})
            store.checkpoint(job["id"], "research", "complete", "verified")
            reopened = JobStore(Path(directory)).get(job["id"])
            self.assertEqual(reopened["payload"]["narration"], "test")
            self.assertEqual(reopened["checkpoints"][0]["detail"], "verified")

    def test_production_events_are_append_only_and_resume_by_cursor(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Ramayana", {"topic": "Ramayana"})
            store.checkpoint(job["id"], "ollama_planning", "running", "Ollama is drafting the storyboard.")
            store.checkpoint(job["id"], "ollama_planning", "complete", "Ollama finished the storyboard.")
            store.checkpoint(job["id"], "blender_scene_01", "running", "Blender is rendering scene 1.")

            reopened = JobStore(Path(directory))
            first_page = reopened.list_events(job["id"], after=0, limit=2)
            next_page = reopened.list_events(job["id"], after=first_page[-1]["id"], limit=10)

            self.assertEqual([event["status"] for event in first_page], ["running", "complete"])
            self.assertEqual(first_page[0]["stage"], "ollama_planning")
            self.assertEqual(len(next_page), 1)
            self.assertEqual(next_page[0]["stage"], "blender_scene_01")
            self.assertGreater(next_page[0]["id"], first_page[-1]["id"])

    def test_event_cursor_is_scoped_to_job(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            first = store.create("First", {})
            second = store.create("Second", {})
            store.checkpoint(first["id"], "assembly", "running", "FFmpeg started.")
            self.assertEqual(store.list_events(second["id"]), [])

    def test_generated_plan_payload_survives_update_and_reopen(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Aircraft", {"auto_plan": True})
            plan = {
                "auto_plan": False,
                "narration": "A wing changes airflow.",
                "plan": {"storyboard": [{"scene": 1}]},
            }
            store.update_payload(job["id"], plan)
            store.update(job["id"], title="Aircraft lift explained", stage="local_research", progress=18)
            reopened = JobStore(Path(directory)).get(job["id"])
            self.assertEqual(reopened["payload"], plan)
            self.assertEqual(reopened["title"], "Aircraft lift explained")
            self.assertEqual(reopened["stage"], "local_research")
            self.assertEqual(reopened["progress"], 18)

    def test_list_summaries_exposes_status_without_large_payload_or_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Aircraft engine", {
                "auto_plan": True,
                "topic": "How a turbofan works",
                "aspect_ratio": "9:16",
                "duration_label": "60–90 seconds",
                "source_project_id": "d3c0a5de-0d30-4ad9-a012-6f2f1b13f03e",
                "research_notes": "A long research document that should not be returned.",
            })
            store.update(job["id"], status="failed", stage="failed", progress=5, error="Narration too short.")

            summaries = store.list_summaries()

            self.assertEqual(len(summaries), 1)
            summary = summaries[0]
            self.assertEqual(summary["id"], job["id"])
            self.assertEqual(summary["status"], "failed")
            self.assertEqual(summary["stage"], "failed")
            self.assertEqual(summary["progress"], 5)
            self.assertEqual(summary["topic"], "How a turbofan works")
            self.assertEqual(summary["aspect_ratio"], "9:16")
            self.assertEqual(summary["duration_label"], "60–90 seconds")
            self.assertEqual(summary["source_project_id"], "d3c0a5de-0d30-4ad9-a012-6f2f1b13f03e")
            self.assertEqual(summary["error"], "Narration too short.")
            self.assertFalse(summary["video_available"])
            self.assertNotIn("output_path", summary)
            self.assertNotIn("payload", summary)
            self.assertNotIn("research_notes", summary)

    def test_update_rejects_unapproved_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Aircraft", {})
            with self.assertRaisesRegex(ValueError, "Unsupported job fields"):
                store.update(job["id"], payload="not JSON")


    def test_story_bible_survives_reopen_and_versions_on_continuation(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            bible = {
                "universe": "ramayana",
                "characters": [{"id": "rama", "name": "Rama"}],
                "timeline": [{"event_id": "departure"}],
                "current_state": {"location": "Forest path", "next_scene": "Continue the journey."},
            }
            created = store.save_story_bible(None, "Ramayana", bible)
            first_id = created["id"]
            self.assertEqual(created["version"], 1)

            next_bible = {
                **bible,
                "timeline": [
                    {"event_id": "departure"},
                    {"event_id": "forest-meeting"},
                ],
                "current_state": {"location": "Forest hermitage", "next_scene": "Continue."},
            }
            updated = store.save_story_bible(first_id, "Ramayana", next_bible)
            reopened = JobStore(Path(directory))
            saved = reopened.get_story_bible(first_id)
            self.assertEqual(updated["version"], 2)
            self.assertEqual(saved["payload"]["timeline"][-1]["event_id"], "forest-meeting")
            self.assertEqual(saved["payload"]["current_state"]["location"], "Forest hermitage")
            self.assertEqual(reopened.list_story_bibles()[0]["characters"][0]["name"], "Rama")


    def test_delete_finished_job_removes_owned_files_events_and_unshared_story_bible(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = JobStore(root)
            bible = store.save_story_bible(None, "Ramayana", {"characters": []})
            job = store.create("Ramayana scene", {"story_bible_id": bible["id"]})
            store.checkpoint(job["id"], "render", "complete", "Rendered.")
            job_dir = root / "jobs" / job["id"]
            job_dir.mkdir(parents=True)
            artifact = job_dir / "scene_001.png"
            artifact.write_bytes(b"image-data")
            store.update(job["id"], status="completed")

            deleted = store.delete_job(job["id"])

            self.assertIsNone(store.get(job["id"]))
            self.assertFalse(job_dir.exists())
            self.assertIsNone(store.get_story_bible(bible["id"]))
            self.assertEqual(deleted["deleted_files"], 1)
            self.assertEqual(deleted["deleted_bytes"], len(b"image-data"))
            self.assertEqual(store.list_events(job["id"]), [])

    def test_delete_job_preserves_story_bible_referenced_by_another_job(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            bible = store.save_story_bible(None, "Shared story", {"characters": []})
            first = store.create("First", {"story_bible_id": bible["id"]})
            second = store.create("Second", {"story_bible_id": bible["id"]})
            store.update(first["id"], status="failed")

            store.delete_job(first["id"])

            self.assertIsNotNone(store.get_story_bible(bible["id"]))
            self.assertIsNotNone(store.get(second["id"]))

    def test_retry_reuses_same_job_and_clears_previous_attempt_activity(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = JobStore(root)
            job = store.create("Paper airplane", {"topic": "How it flies", "auto_plan": False})
            store.checkpoint(job["id"], "narration", "failed", "Narration too short")
            job_dir = root / "jobs" / job["id"]
            job_dir.mkdir(parents=True)
            (job_dir / "old-frame.png").write_bytes(b"old")
            store.update(job["id"], status="failed", stage="failed", progress=75, error="Narration too short")
            retried = store.reset_for_retry(job["id"], {"topic": "How it flies", "auto_plan": True})
            self.assertEqual(retried["id"], job["id"])
            self.assertEqual(retried["status"], "queued")
            self.assertEqual(retried["progress"], 0)
            self.assertIsNone(retried["error"])
            self.assertTrue(retried["payload"]["auto_plan"])
            self.assertEqual(retried["checkpoints"], [])
            self.assertEqual(store.list_events(job["id"]), [])
            self.assertFalse(job_dir.exists())

    def test_cleanup_old_finished_jobs_keeps_latest_and_preserves_active_jobs(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            old = store.create("Old", {})
            store.update(old["id"], status="completed")
            latest = store.create("Latest", {})
            store.update(latest["id"], status="failed")
            active = store.create("Active", {})
            result = store.cleanup_old_finished_jobs()
            self.assertEqual(result["kept_job_id"], latest["id"])
            self.assertEqual(result["deleted_job_ids"], [old["id"]])
            self.assertIsNone(store.get(old["id"]))
            self.assertIsNotNone(store.get(latest["id"]))
            self.assertIsNotNone(store.get(active["id"]))

    def test_delete_job_rejects_queued_or_running_productions(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Still running", {})
            with self.assertRaisesRegex(ValueError, "Only completed or failed"):
                store.delete_job(job["id"])
            self.assertIsNotNone(store.get(job["id"]))


if __name__ == "__main__":
    unittest.main()
