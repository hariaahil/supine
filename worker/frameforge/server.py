"""Loopback-only authenticated API for the FrameForge desktop worker."""
from __future__ import annotations
import os, secrets
from pathlib import Path
from threading import Thread
from fastapi import FastAPI, Header, HTTPException, BackgroundTasks
from pydantic import BaseModel, Field
from .asset_cache import AssetCache
from .job_store import JobStore
from .pipeline import run_job
from .tooling import probe_tools

ROOT=Path(os.environ.get('FRAMEFORGE_DATA_DIR',Path.home()/'.frameforge')).expanduser(); ROOT.mkdir(parents=True,exist_ok=True)
TOKEN_FILE=ROOT/'worker.token'
if not TOKEN_FILE.exists():
    TOKEN_FILE.write_text(secrets.token_urlsafe(32),encoding='utf-8')
    try: TOKEN_FILE.chmod(0o600)
    except OSError: pass
TOKEN=TOKEN_FILE.read_text(encoding='utf-8').strip()
store=JobStore(ROOT); cache=AssetCache(ROOT)
app=FastAPI(title='FrameForge Local Worker',version='0.1.0')
class JobRequest(BaseModel):
    title: str=Field(min_length=3,max_length=160)
    narration: str|None=Field(default=None,max_length=12000)

def auth(authorization: str|None):
    if not authorization or not secrets.compare_digest(authorization.removeprefix('Bearer ').strip(),TOKEN):
        raise HTTPException(401,'Worker token missing or invalid. Read worker.token on this PC.')
@app.get('/health')
def health(): return {'ok':True,'service':'frameforge-local-worker','version':'0.1.0'}
@app.get('/tools')
def tools(authorization: str|None=Header(default=None)):
    auth(authorization); return {'tools':probe_tools()}
@app.get('/assets/stats')
def assets(authorization: str|None=Header(default=None)):
    auth(authorization); return cache.stats()
@app.post('/jobs',status_code=202)
def create_job(request: JobRequest, background: BackgroundTasks, authorization: str|None=Header(default=None)):
    auth(authorization); job=store.create(request.title,request.model_dump()); background.add_task(run_job,job['id'],store,cache); return job
@app.get('/jobs')
def list_jobs(authorization: str|None=Header(default=None)):
    auth(authorization); return {'jobs':store.list()}
@app.get('/jobs/{job_id}')
def get_job(job_id: str, authorization: str|None=Header(default=None)):
    auth(authorization); job=store.get(job_id)
    if not job: raise HTTPException(404,'Job not found')
    return job
