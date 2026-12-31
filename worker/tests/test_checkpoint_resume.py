import tempfile
import unittest
from pathlib import Path

from frameforge.job_store import JobStore


class CheckpointResumeStoreTests(unittest.TestCase):
    def test_retry_preserves_job_workspace_and_completed_checkpoints(self):
        with tempfile.TemporaryDirectory() as temporary:
            store = JobStore(temporary)
            job = store.create("Resume test", {"topic": "test"})
            job_dir = Path(temporary) / "jobs" / job["id"]
            job_dir.mkdir(parents=True)
            artifact = job_dir / "scene_01.mp4"
            artifact.write_bytes(b"validated scene output")
            store.checkpoint(job["id"], "blender_scene_01", "complete", "Rendered scene 1.")
            store.checkpoint(job["id"], "blender_scene_02", "failed", "GPU render failed.")
            store.update(job["id"], status="failed", stage="failed", error="GPU render failed.")

            retried = store.reset_for_retry(job["id"], {"topic": "test"})
            self.assertEqual(retried["status"], "queued")
            self.assertTrue(artifact.is_file())
            checkpoints = {item["stage"]: item["status"] for item in retried["checkpoints"]}
            self.assertEqual(checkpoints["blender_scene_01"], "complete")
            self.assertEqual(checkpoints["blender_scene_02"], "interrupted")
            self.assertTrue(any(item["stage"] == "retry" for item in store.list_events(job["id"])))

    def test_retry_still_rejects_active_and_completed_jobs(self):
        with tempfile.TemporaryDirectory() as temporary:
            store = JobStore(temporary)
            job = store.create("Protected job", {})
            with self.assertRaisesRegex(ValueError, "Only failed"):
                store.reset_for_retry(job["id"], {})


if __name__ == "__main__":
    unittest.main()
