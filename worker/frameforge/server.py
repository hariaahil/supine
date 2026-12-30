"""Loopback-only authenticated API for the FrameForge desktop worker."""
from __future__ import annotations
import os, secrets
from pathlib import Path
from fastapi import FastAPI, Header, HTTPException, BackgroundTasks
from pydantic import BaseModel, Field
from typing import Literal
from .asset_cache import AssetCache
from .job_store import JobStore
from .pipeline import run_job
from .provider_manager import ProviderManager
from .tooling import probe_tools

ROOT=Path(os.environ.get('FRAMEFORGE_DATA_DIR',Path.home()/'.frameforge')).expanduser(); ROOT.mkdir(parents=True,exist_ok=True)
TOKEN_FILE=ROOT/'worker.token'
if not TOKEN_FILE.exists():
    TOKEN_FILE.write_text(secrets.token_urlsafe(32),encoding='utf-8')
    try: TOKEN_FILE.chmod(0o600)
    except OSError: pass
TOKEN=TOKEN_FILE.read_text(encoding='utf-8').strip()
store=JobStore(ROOT); cache=AssetCache(ROOT)
provider_manager=ProviderManager.from_environment()
app=FastAPI(title='FrameForge Local Worker',version='0.2.0')

class JobRequest(BaseModel):
    title: str=Field(min_length=3,max_length=160)
    narration: str|None=Field(default=None,max_length=12000)

class ChatMessage(BaseModel):
    role: Literal['system','user','assistant']
    content: str=Field(min_length=1,max_length=12000)

class ChatRequest(BaseModel):
    messages: list[ChatMessage]=Field(min_length=1,max_length=32)
    capability: str=Field(default='chat',min_length=1,max_length=64)
    temperature: float=Field(default=0.4,ge=0,le=2)
    max_tokens: int=Field(default=1200,ge=1,le=4096)

def auth(authorization: str|None):
    if not authorization or not secrets.compare_digest(authorization.removeprefix('Bearer ').strip(),TOKEN):
        raise HTTPException(401,'Worker token missing or invalid. Read worker.token on this PC.')

@app.get('/health')
def health(): return {'ok':True,'service':'frameforge-local-worker','version':'0.2.0'}

@app.get('/tools')
def tools(authorization: str|None=Header(default=None)):
    auth(authorization); return {'tools':probe_tools()}

@app.get('/providers')
def providers(authorization: str|None=Header(default=None)):
    auth(authorization); return {'providers':provider_manager.status(),'paid_usage_enabled':provider_manager.allow_paid}

@app.post('/ai/chat')
def ai_chat(request: ChatRequest, authorization: str|None=Header(default=None)):
    auth(authorization)
    try:
        return provider_manager.chat(
            [message.model_dump() for message in request.messages],
            capability=request.capability, temperature=request.temperature, max_tokens=request.max_tokens,
        )
    except ValueError as exc:
        raise HTTPException(400,str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(503,str(exc)) from exc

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
