import tempfile, unittest
from pathlib import Path
from frameforge.job_store import JobStore

class JobStoreTests(unittest.TestCase):
    def test_job_and_checkpoint_survive_reopen(self):
        with tempfile.TemporaryDirectory() as d:
            store=JobStore(Path(d)); job=store.create('Aircraft',{'narration':'test'})
            store.checkpoint(job['id'],'research','complete','verified')
            reopened=JobStore(Path(d)).get(job['id'])
            self.assertEqual(reopened['payload']['narration'],'test')
            self.assertEqual(reopened['checkpoints'][0]['detail'],'verified')

if __name__=='__main__': unittest.main()
