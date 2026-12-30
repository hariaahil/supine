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

    def test_update_rejects_unapproved_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JobStore(Path(directory))
            job = store.create("Aircraft", {})
            with self.assertRaisesRegex(ValueError, "Unsupported job fields"):
                store.update(job["id"], payload="not JSON")


if __name__ == "__main__":
    unittest.main()
