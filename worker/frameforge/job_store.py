"""SQLite-backed jobs and durable stage checkpoints."""
from __future__ import annotations
import json, os, sqlite3, time, uuid
from pathlib import Path

class JobStore:
    def __init__(self, root: str | Path | None = None):
        self.root = Path(root or os.environ.get("FRAMEFORGE_DATA_DIR", Path.home()/".frameforge")).expanduser()
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = self.root / "jobs.sqlite3"
        with self.connect() as c:
            c.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, stage TEXT NOT NULL, progress INTEGER NOT NULL, payload TEXT NOT NULL, output_path TEXT, error TEXT, created REAL NOT NULL, updated REAL NOT NULL)")
            c.execute("CREATE TABLE IF NOT EXISTS checkpoints (job_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, updated REAL NOT NULL, PRIMARY KEY(job_id,stage))")
    def connect(self):
        c=sqlite3.connect(self.db, timeout=30); c.row_factory=sqlite3.Row; return c
    def create(self, title: str, payload: dict) -> dict:
        now=time.time(); jid=str(uuid.uuid4())
        with self.connect() as c: c.execute("INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)",(jid,title,"queued","queued",0,json.dumps(payload),None,None,now,now))
        return self.get(jid)
    def get(self, jid: str) -> dict | None:
        with self.connect() as c:
            r=c.execute("SELECT * FROM jobs WHERE id=?",(jid,)).fetchone()
            if not r:return None
            d=dict(r); d["payload"]=json.loads(d["payload"]); d["checkpoints"]=[dict(x) for x in c.execute("SELECT stage,status,detail,updated FROM checkpoints WHERE job_id=? ORDER BY updated",(jid,)).fetchall()]
            return d
    def list(self):
        with self.connect() as c: ids=[r[0] for r in c.execute("SELECT id FROM jobs ORDER BY created DESC LIMIT 50").fetchall()]
        return [self.get(i) for i in ids]
    def update(self,jid,**fields):
        fields["updated"]=time.time(); keys=list(fields)
        with self.connect() as c:c.execute("UPDATE jobs SET "+", ".join(f"{k}=?" for k in keys)+" WHERE id=?",[fields[k] for k in keys]+[jid])
    def checkpoint(self,jid,stage,status,detail=""):
        with self.connect() as c:c.execute("INSERT INTO checkpoints VALUES (?,?,?,?,?) ON CONFLICT(job_id,stage) DO UPDATE SET status=excluded.status,detail=excluded.detail,updated=excluded.updated",(jid,stage,status,detail,time.time()))
