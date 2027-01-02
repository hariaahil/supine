import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AudioLines, Clapperboard, Download, Film, FolderOpen, Layers3, Mic2, MousePointer2, Pause, Play, Plus, Redo2, Scissors, Settings2, Sparkles, Undo2, Upload, Users, WandSparkles, ZoomIn, ZoomOut, Trash2, Save, FileUp } from 'lucide-react';
import { initialProject, type StudioProject, type Track, type Clip } from './project';
import { drawFrame, isStudioProject, makeProjectSnapshot } from './engine';
import { drawStudioFrame, getPreviewDimensions, getRenderDimensions } from './studio/renderEngine';
import type { StudioDocument } from './studio/types';
import { normalizeStudioDocument } from './studio/mcpRegistry';
import { createMotionPresetKeyframes, DEFAULT_TRANSFORM, sampleTransform, upsertKeyframe, type MotionPreset, type Transform } from './animation';
import { StudioWorkbench } from './studio/StudioWorkbench';

const STORE_KEY = 'supine.studio.project.v1';
const ASSET_KEY = 'supine.studio.assets.v1';
type ProjectOption = { id: string; name: string };
const readProject = (): StudioProject => {
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) { const value = JSON.parse(raw); if (isStudioProject(value)) return (value as {project?:StudioProject}).project ?? value as StudioProject; } } catch {}
  return initialProject;
};
const readAssets = (projectId?: string): Record<string,string> => { try { const value: unknown = JSON.parse((localStorage.getItem(projectId ? ASSET_KEY + '.' + projectId : ASSET_KEY) ?? (projectId === 'project-demo' ? localStorage.getItem(ASSET_KEY) : null)) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string,string] => typeof entry[1] === 'string')) : {}; } catch { return {}; } };
const uid = () => crypto.randomUUID?.() ?? 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2,7);

export default function App() {
  const [project,setProject] = useState<StudioProject>(readProject);
  const [studioDocument,setStudioDocument] = useState<StudioDocument | null>(null);
  const [assets,setAssets] = useState<Record<string,string>>(readAssets);
  const [activeProjectId,setActiveProjectId] = useState(project.id);
  const [projectOptions,setProjectOptions] = useState<ProjectOption[]>([{ id: project.id, name: project.name }]);
  const [selected,setSelected] = useState(project.tracks.flatMap(track=>track.clips)[0]?.id ?? '');
  const [prompt,setPrompt] = useState('');
  const [showHub,setShowHub] = useState(false);
  const [messages,setMessages] = useState<string[]>(['Studio is ready. Use the director to add scenes, tracks, or adjust the selected clip.']);
  const [playing,setPlaying] = useState(false);
  const [time,setTime] = useState(Math.min(12,project.duration));
  const [zoom,setZoom] = useState(1);
  const [history,setHistory] = useState<StudioProject[]>([]);
  const [future,setFuture] = useState<StudioProject[]>([]);
  const [activeTab,setActiveTab] = useState<'director'|'inspector'>('director');
  const [notice,setNotice] = useState('All changes are saved locally in this browser.');
  const [mcpLive,setMcpLive] = useState(false);
  const [mcpEvents,setMcpEvents] = useState<Array<{ id: string; time: string; message: string }>>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const rafRef = useRef<number>(0);
  const remoteRenderActiveRef = useRef(false);
  const lastRef = useRef<number>(0);
  const renderStateRef = useRef({project,time,assets,studioDocument});
  // The main editor must hydrate from the same Durable Object as MCP even when
  // Studio Hub is closed. Keep a snapshot to distinguish remote changes from
  // local edits and avoid writing the initial localStorage value over MCP data.
  const sharedHydratedRef = useRef(false);
  const sharedSnapshotRef = useRef('');
  const sharedDocumentSnapshotRef = useRef('');
  renderStateRef.current = {project,time,assets,studioDocument};
  const handleHubProjectChange = useCallback((next: StudioProject) => {
    const previousIds = new Set(project.tracks.flatMap(track => track.clips.map(item => item.id)));
    const clips = next.tracks.flatMap(track => track.clips);
    const added = clips.find(item => !previousIds.has(item.id));
    setProject(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    if (added) {
      setSelected(added.id);
      setTime(added.start);
    } else {
      setSelected(current => clips.some(item => item.id === current) ? current : clips[0]?.id ?? '');
    }
  }, [project]);
  const clip = useMemo(() => project.tracks.flatMap(t=>t.clips).find(c=>c.id===selected),[project,selected]);
  const scale = 7*zoom;
  useEffect(()=>{ try { localStorage.setItem(STORE_KEY,JSON.stringify(project)); } catch { setNotice('Project autosave failed because browser storage is full. Export a project backup.'); } },[project]);
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    let active = true;
    const refreshSharedProject = async () => {
      try {
        const response = await fetch('/api/studio');
        if (!response.ok) throw new Error('Shared project load failed (' + response.status + ')');
        const payload = await response.json() as { document?: StudioDocument; activeProjectId?: string; projects?: ProjectOption[] };
        const normalizedDocument = payload.document ? normalizeStudioDocument(payload.document) : null;
        const remoteProject = normalizedDocument?.project;
        if (normalizedDocument && JSON.stringify(normalizedDocument) !== JSON.stringify(payload.document)) {
          void fetch('/api/studio', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document: normalizedDocument }) });
        }
        if (payload.projects) setProjectOptions(payload.projects);
        if (payload.activeProjectId) setActiveProjectId(payload.activeProjectId);
        if (!active || !remoteProject || !Array.isArray(remoteProject.tracks)) return;
        const snapshot = JSON.stringify(remoteProject);
        if (!sharedHydratedRef.current) {
          sharedHydratedRef.current = true;
          sharedSnapshotRef.current = snapshot;
          sharedDocumentSnapshotRef.current = JSON.stringify(normalizedDocument ?? null);
          if (normalizedDocument) setStudioDocument(normalizedDocument);
          setProject(remoteProject);
          setAssets(readAssets(payload.activeProjectId || remoteProject.id));
          const firstClip = remoteProject.tracks.flatMap(track => track.clips)[0];
          setSelected(firstClip?.id ?? '');
          setTime(0);
          setNotice('Connected to shared Supine Studio project storage.');
          setMcpLive(true);
          setMcpEvents([{ id: uid(), time: new Date().toLocaleTimeString(), message: `Connected · rev ${remoteProject.revision} (${remoteProject.tracks.flatMap(t => t.clips).length} clips)` }]);
          return;
        }
        const documentSnapshot = JSON.stringify(payload.document ?? null);
        if (documentSnapshot !== sharedDocumentSnapshotRef.current && normalizedDocument) {
          sharedDocumentSnapshotRef.current = documentSnapshot;
          setStudioDocument(normalizedDocument);
        }
        if (snapshot !== sharedSnapshotRef.current) {
          sharedSnapshotRef.current = snapshot;
          if (payload.document) setStudioDocument(payload.document);
          setProject(remoteProject);
          setAssets(readAssets(payload.activeProjectId || remoteProject.id));
          setSelected(current => remoteProject.tracks.flatMap(track => track.clips).some(item => item.id === current)
            ? current
            : remoteProject.tracks.flatMap(track => track.clips)[0]?.id ?? '');
          const clipCount = remoteProject.tracks.flatMap(t => t.clips).length;
          const sceneCount = normalizedDocument?.scenes.length ?? 0;
          const charCount = normalizedDocument?.characters.length ?? 0;
          const assetCount = normalizedDocument?.assets.length ?? 0;
          const summary = `rev ${remoteProject.revision} · ${sceneCount} scene(s), ${charCount} char(s), ${clipCount} clip(s), ${assetCount} asset(s)`;
          setNotice(`Project updated from MCP (${summary}).`);
          setMcpLive(true);
          setMcpEvents(prev => [{ id: uid(), time: new Date().toLocaleTimeString(), message: summary }, ...prev].slice(0, 12));
        }
      } catch {
        if (active && !sharedHydratedRef.current) setNotice('Shared project storage is temporarily unavailable; local project remains open.');
      }
    };
    void refreshSharedProject();
    const interval = window.setInterval(() => void refreshSharedProject(), 1500);
    return () => { active = false; window.clearInterval(interval); };
  }, []);
  useEffect(() => {
    if (!sharedHydratedRef.current) return;
    const snapshot = JSON.stringify(project);
    if (snapshot === sharedSnapshotRef.current) return;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/studio', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ document: { project }, projectId: activeProjectId }),
        });
        if (!response.ok) throw new Error('Shared project save failed (' + response.status + ')');
        sharedSnapshotRef.current = snapshot;
      } catch {
        setNotice('Could not sync this edit to shared Studio storage. Your local edit is still open.');
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [project, activeProjectId]);
  useEffect(()=>{ try { localStorage.setItem(ASSET_KEY + '.' + activeProjectId,JSON.stringify(assets)); } catch { setNotice('Asset storage is full. Export the project and assets to keep a backup.'); } },[assets]);
  useEffect(()=>{ const canvas=canvasRef.current; if(!canvas)return; const dimensions=getPreviewDimensions(studioDocument?.renderSettings);if(canvas.width!==dimensions.width)canvas.width=dimensions.width;if(canvas.height!==dimensions.height)canvas.height=dimensions.height;canvas.style.aspectRatio=dimensions.width+'/'+dimensions.height;const ctx=canvas.getContext('2d'); if(!ctx)return; const render=(p:StudioProject,doc:StudioDocument|null,at:number,a:Record<string,string>)=>{if(doc)drawStudioFrame(ctx,p,doc,at,a,()=>{const latest=renderStateRef.current;if(latest.studioDocument)drawStudioFrame(ctx,latest.project,latest.studioDocument,latest.time,latest.assets);});else drawFrame(ctx,p,at,a);}; render(project,studioDocument,time,assets); },[project,studioDocument,time,assets]);
  // MCP render requests are persisted by the Durable Object. The open Studio
  // editor acts as the render consumer because canvas/MediaRecorder are browser APIs.
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    let disposed = false;
    const persistJobs = async (projectSnapshot: StudioProject, projectId: string, jobs: Array<Record<string, unknown>>) => {
      const response = await fetch('/api/studio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, document: { project: projectSnapshot, renderJobs: jobs } }),
      });
      if (!response.ok) throw new Error('Could not update render job (' + response.status + ')');
    };
    const poll = async () => {
      if (disposed || remoteRenderActiveRef.current) return;
      try {
        const response = await fetch('/api/studio');
        if (!response.ok) return;
        const payload = await response.json() as {
          document?: { project?: StudioProject; renderJobs?: Array<Record<string, unknown>> };
          activeProjectId?: string;
        };
        const doc = payload.document;
        if (!doc?.project || !Array.isArray(doc.renderJobs)) return;
        const projectSnapshot = doc.project;
        const projectId = payload.activeProjectId || projectSnapshot.id;
        // A browser tab can close or reload after claiming a job. Requeue jobs
        // whose heartbeat has stopped so another open Studio tab can resume them.
        const staleBefore = Date.now() - 90_000;
        const staleJob = doc.renderJobs.find(job =>
          job.status === 'rendering' &&
          typeof job.updatedAt === 'string' &&
          Number.isFinite(Date.parse(job.updatedAt)) &&
          Date.parse(job.updatedAt) < staleBefore
        );
        if (staleJob) {
          const recoveredAt = new Date().toISOString();
          const recoveredJobs = doc.renderJobs.map(job => job.id === staleJob.id
            ? { ...job, status: 'queued', progress: 0, framesRendered: 0, updatedAt: recoveredAt, error: 'Recovered after the previous browser render session stopped.' }
            : job);
          await persistJobs(projectSnapshot, projectId, recoveredJobs);
          doc.renderJobs = recoveredJobs;
        }
        const queued = doc.renderJobs.find(job => job.status === 'queued');
        if (!queued || typeof queued.id !== 'string') return;
        remoteRenderActiveRef.current = true;
        const latestRenderState = renderStateRef.current;
        const renderSettings = latestRenderState.studioDocument?.renderSettings;
        const fps = renderSettings?.fps ?? 24;
        const sceneClip = queued.scope === 'scene' && typeof queued.targetId === 'string'
          ? projectSnapshot.tracks.find(track => track.kind === 'video')?.clips.find(item => item.id === queued.targetId)
          : undefined;
        const start = sceneClip?.start ?? 0;
        const duration = sceneClip?.duration ?? projectSnapshot.duration;
        const totalFrames = Math.max(1, Math.ceil(duration * fps));
        const now = new Date().toISOString();
        let jobs = doc.renderJobs.map(job => job.id === queued.id
          ? { ...job, status: 'rendering', progress: 0, framesRendered: 0, totalFrames, updatedAt: now }
          : job);
        await persistJobs(projectSnapshot, projectId, jobs);
        const canvas = document.createElement('canvas');
        const renderDimensions = getRenderDimensions(renderSettings);
        canvas.width = renderDimensions.width;
        canvas.height = renderDimensions.height;
        const context = canvas.getContext('2d');
        if (!context || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
          throw new Error('This browser does not support canvas video recording. Open Studio in a supported desktop or Android browser.');
        }
        const requestedFormat = typeof queued.format === 'string' ? queued.format : 'webm';
        const mimeCandidates = requestedFormat === 'mp4'
          ? ['video/mp4']
          : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
        const mimeType = mimeCandidates.find(type => MediaRecorder.isTypeSupported(type));
        if (!mimeType) throw new Error('This browser cannot encode ' + requestedFormat.toUpperCase() + '. Choose WebM or use a browser with MP4 recording support.');
        const stream = canvas.captureStream(fps);
        let renderAudioContext: AudioContext | undefined;
        const audioClips = projectSnapshot.tracks.filter(track => track.kind === 'voice' || track.kind === 'music' || track.kind === 'sfx').flatMap(track => track.clips.map(clip => ({ clip, url: latestRenderState.assets[clip.id] })).filter(item => !!item.url));
        if (audioClips.length) {
          renderAudioContext = new AudioContext();
          await renderAudioContext.resume();
          const destination = renderAudioContext.createMediaStreamDestination();
          for (const item of audioClips) {
            try {
              const response = await fetch(item.url!);
              const buffer = await renderAudioContext.decodeAudioData(await response.arrayBuffer());
              const source = renderAudioContext.createBufferSource();
              source.buffer = buffer;
              source.connect(destination);
              const offset = Math.max(0, item.clip.start - start);
              const sourceOffset = Math.max(0, start - item.clip.start);
              const remaining = Math.min(buffer.duration - sourceOffset, item.clip.duration - sourceOffset, duration - offset);
              if (offset < duration && remaining > 0) source.start(renderAudioContext.currentTime + offset, sourceOffset, remaining);
            } catch (audioError) { console.warn('Skipping unreadable render audio clip', item.clip.name, audioError); }
          }
          const audioTrack = destination.stream.getAudioTracks()[0];
          if (audioTrack) stream.addTrack(audioTrack);
        }
        const recorder = new MediaRecorder(stream, { mimeType });
        const chunks: BlobPart[] = [];
        const fileExtension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
        let frame = 0;
        let lastPersistedFrame = 0;
        let timer = 0;
        let finishing = false;
        const fileName = projectSnapshot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + String(queued.scope || 'movie') + '.' + fileExtension;
        const finish = async (error?: string) => {
          if (finishing) return;
          finishing = true;
          window.clearTimeout(timer);
          // Prevent a second onstop callback when finalizing an error path.
          if (recorder.state !== 'inactive') {
            recorder.onstop = null;
            try { recorder.stop(); } catch {}
          }
          stream.getTracks().forEach(track => track.stop());
          void renderAudioContext?.close();
          if (!disposed && !error) {
            const blob = new Blob(chunks, { type: mimeType });
            if (!blob.size) error = 'The browser produced an empty video file.';
            else {
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = fileName;
              document.body.appendChild(link);
              link.click();
              link.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
          }
          const finalJobs = jobs.map(job => {
            if (job.id !== queued.id) return job;
            const { error: _previousError, ...cleanJob } = job;
            return {
              ...cleanJob,
              status: error ? 'failed' : 'completed',
              progress: error ? Number(job.progress || 0) : 100,
              framesRendered: error ? Number(job.framesRendered || 0) : totalFrames,
              totalFrames,
              ...(error ? { error } : { outputUrl: 'downloaded-in-browser' }),
              updatedAt: new Date().toISOString(),
            };
          });
          try { await persistJobs(projectSnapshot, projectId, finalJobs); } catch (saveError) {
            console.error('Could not save final render status', saveError);
          }
          if (!disposed) setNotice(error ? 'Render failed: ' + error : 'Render completed and downloaded: ' + fileName);
          remoteRenderActiveRef.current = false;
        };
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => { void finish('Browser video recording failed.'); };
        recorder.onstop = () => { void finish(); };
        recorder.start(250);
        const capture = async () => {
          if (finishing) return;
          try {
            if (disposed) { await finish('Render session ended before capture completed.'); return; }
            const current = start + Math.min(duration, frame / fps);
            const latest=renderStateRef.current; if(latest.studioDocument) drawStudioFrame(context,projectSnapshot,latest.studioDocument,current,latest.assets); else drawFrame(context, projectSnapshot, current, latest.assets, { width: canvas.width, height: canvas.height });
            frame += 1;
            if (frame >= totalFrames) {
              if (recorder.state !== 'inactive') recorder.stop();
              return;
            }
            if (frame - lastPersistedFrame >= fps) {
              lastPersistedFrame = frame;
              const progress = Math.min(99, Math.round(frame / totalFrames * 100));
              jobs = jobs.map(job => job.id === queued.id
                ? { ...job, status: 'rendering', progress, framesRendered: frame, totalFrames, updatedAt: new Date().toISOString() }
                : job);
              try { await persistJobs(projectSnapshot, projectId, jobs); } catch (saveError) { console.error('Render progress update failed', saveError); }
            }
            timer = window.setTimeout(() => { void capture(); }, 1000 / fps);
          } catch (error) {
            console.error('Render frame capture failed', error);
            await finish(error instanceof Error ? error.message : String(error));
          }
        };
        void capture();
      } catch (error) {
        console.error('Remote render consumer failed', error);
        remoteRenderActiveRef.current = false;
        try {
          const response = await fetch('/api/studio');
          const payload = await response.json() as { document?: { project?: StudioProject; renderJobs?: Array<Record<string, unknown>> }; activeProjectId?: string };
          const doc = payload.document;
          if (doc?.project && Array.isArray(doc.renderJobs)) {
            const message = String(error);
            const jobs = doc.renderJobs.map(job => job.status === 'rendering' || job.status === 'queued'
              ? { ...job, status: 'failed', error: message, updatedAt: new Date().toISOString() }
              : job);
            await persistJobs(doc.project, payload.activeProjectId || doc.project.id, jobs);
          }
        } catch (saveError) { console.error('Could not persist render failure', saveError); }
        if (!disposed) setNotice('Render failed: ' + String(error));
      }
    };
    const interval = window.setInterval(() => { void poll(); }, 1200);
    void poll();
    return () => { disposed = true; window.clearInterval(interval); };
  }, []);
  useEffect(()=>{ if(!playing)return; const tick=(now:number)=>{ if(!lastRef.current)lastRef.current=now; const dt=(now-lastRef.current)/1000; lastRef.current=now; setTime(t=>{const next=t+dt; if(next>=project.duration){setPlaying(false);return project.duration;}return next;}); rafRef.current=requestAnimationFrame(tick); }; rafRef.current=requestAnimationFrame(tick); return ()=>{cancelAnimationFrame(rafRef.current);lastRef.current=0;}; },[playing,project.duration]);
  const commit=useCallback((next:StudioProject)=>{setHistory(h=>[...h.slice(-39),project]);setFuture([]);setProject({...next,revision:project.revision+1});},[project]);
  const updateClip=(id:string,patch:Partial<Clip>)=>commit({...project,tracks:project.tracks.map(t=>({...t,clips:t.clips.map(c=>c.id===id?{...c,...patch,start:Math.max(0,Math.min(project.duration-.1,patch.start??c.start)),duration:Math.max(.1,Math.min(project.duration-Math.max(0,Math.min(project.duration-.1,patch.start??c.start)),patch.duration??c.duration))}:c)}))});
  const resizeProject=(duration:number)=>{const nextDuration=Math.max(10,Math.min(600,duration));commit({...project,duration:nextDuration,tracks:project.tracks.map(track=>({...track,clips:track.clips.map(item=>{const start=Math.min(item.start,nextDuration-.1);return {...item,start,duration:Math.max(.1,Math.min(item.duration,nextDuration-start))};})}))});setTime(t=>Math.min(t,nextDuration));};
  const moveClip=(id:string,delta:number)=>{const c=project.tracks.flatMap(t=>t.clips).find(x=>x.id===id);if(c)updateClip(id,{start:Math.max(0,Math.min(project.duration-c.duration,c.start+delta))});};
  const addTrack=()=>{const n=project.tracks.length+1;commit({...project,tracks:[...project.tracks,{id:uid(),name:'New track '+n,kind:'video',clips:[]}]});};
  const addScene=()=>{const n=project.tracks.find(t=>t.kind==='video');if(!n){addTrack();return;}const start=Math.min(Math.max(0,project.duration-.1),Math.max(0,...n.clips.map(c=>c.start+c.duration)));const duration=Math.min(8,project.duration-start);const c:Clip={id:uid(),name:'New scene',start,duration,color:'#3978aa'};commit({...project,tracks:project.tracks.map(t=>t.id===n.id?{...t,clips:[...t.clips,c]}:t)});setSelected(c.id);setTime(start);};
  const undo=()=>{if(!history.length)return;setFuture(f=>[project,...f]);setProject(history[history.length-1]);setHistory(h=>h.slice(0,-1));};
  const redo=()=>{if(!future.length)return;setHistory(h=>[...h,project]);setProject(future[0]);setFuture(f=>f.slice(1));};
  const download=(name:string,content:BlobPart,type='application/json')=>{const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const applyProjectResponse = (payload: { document?: { project?: StudioProject }; activeProjectId?: string; projects?: ProjectOption[] }) => {
    const next = payload.document?.project;
    if (payload.projects) setProjectOptions(payload.projects);
    if (payload.activeProjectId) setActiveProjectId(payload.activeProjectId);
    if (next) {
      setShowHub(false);
      setProject(next); setAssets(readAssets(payload.activeProjectId || next.id));
      setSelected(next.tracks.flatMap(track => track.clips)[0]?.id ?? ''); setTime(0); setPlaying(false);
      setHistory([]); setFuture([]); sharedSnapshotRef.current = JSON.stringify(next); sharedHydratedRef.current = true;
      setNotice('Opened project: ' + next.name);
    }
  };
  const projectAction = async (action: 'create' | 'switch' | 'duplicate' | 'delete' | 'delete-all', projectId?: string) => {
    try {
      const response = await fetch('/api/studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, projectId, name: action === 'create' ? 'Untitled Project' : undefined }) });
      const payload = await response.json() as { error?: string; document?: { project?: StudioProject }; activeProjectId?: string; projects?: ProjectOption[] };
      if (!response.ok) throw new Error(payload.error || 'Project action failed');
      if (action === 'delete-all') {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith(ASSET_KEY) || key === STORE_KEY) localStorage.removeItem(key);
        }
        setAssets({});
        setStudioDocument(payload.document as StudioDocument);
        setHistory([]); setFuture([]);
      }
      applyProjectResponse(payload);
    } catch (error) { setNotice('Could not change project: ' + String(error)); }
  };
  const exportProject=()=>{download(project.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.supine.json',makeProjectSnapshot(project,assets));setNotice('Project and imported assets exported.');};
  const importProject=(file?:File)=>{if(!file)return;const reader=new FileReader();reader.onload=()=>{try{const parsed:unknown=JSON.parse(String(reader.result));if(!isStudioProject(parsed))throw new Error('Invalid project file');const wrapper=parsed as {project?:StudioProject;assets?:unknown};const p=wrapper.project??parsed as StudioProject;setProject(p);const importedAssets=wrapper.assets&&typeof wrapper.assets==='object'&&!Array.isArray(wrapper.assets)?Object.fromEntries(Object.entries(wrapper.assets).filter((entry):entry is [string,string]=>typeof entry[1]==='string')):{};setAssets(importedAssets);setHistory([]);setFuture([]);setSelected(p.tracks.flatMap(t=>t.clips)[0]?.id??'');setTime(0);setPlaying(false);setNotice('Project and imported assets loaded successfully.');}catch{setNotice('Could not import: this is not a valid Supine project file.');}};reader.readAsText(file);};
  const importAssets=(files:FileList|null)=>{if(!files)return;const selectedFiles=Array.from(files).filter(file=>file.type.startsWith('image/')||file.type.startsWith('audio/'));if(!selectedFiles.length){setNotice('Choose image or audio files to import.');return;}if(selectedFiles.some(file=>file.size>1024*1024)){setNotice('Each media file must be 1 MB or smaller for browser storage.');return;}if(selectedFiles.reduce((total,file)=>total+file.size,0)>2.5*1024*1024){setNotice('Import up to 2.5 MB of media at a time. Export a project backup before importing more.');return;}let completed=0;selectedFiles.forEach(file=>{const reader=new FileReader();reader.onerror=()=>setNotice('Could not read '+file.name+'.');reader.onload=()=>{const id=uid();const start=Math.min(time,Math.max(0,project.duration-.1));const isAudio=file.type.startsWith('audio/');const kind:Track['kind']=isAudio?(file.type.includes('mpeg')||file.type.includes('wav')||file.type.includes('ogg')?'music':'sfx'):'character';const c:Clip={id,name:file.name.replace(/\\.[^.]+$/,''),start,duration:Math.max(.1,project.duration-start),color:isAudio?(kind==='music'?'#39836b':'#9a7b3d'):'#8058b8'};setAssets(a=>({...a,[id]:String(reader.result)}));setStudioDocument(doc=>doc?{...doc,assets:[...doc.assets.filter(item=>item.id!==id),{id,name:file.name,category:isAudio?(kind==='music'?'music':'sound'):'character',tags:[],version:1,dataUrl:String(reader.result)}]}:doc);setProject(p=>{const track=p.tracks.find(t=>t.kind===kind);if(track)return {...p,revision:p.revision+1,tracks:p.tracks.map(t=>t.id===track.id?{...t,clips:[...t.clips,c]}:t)};const newTrack:Track={id:uid(),name:kind==='music'?'Music':kind==='sfx'?'Sound effects':'Characters',kind,clips:[c]};return {...p,revision:p.revision+1,tracks:[...p.tracks,newTrack]};});if(!isAudio)setSelected(id);completed+=1;if(completed===selectedFiles.length)setNotice('Imported '+completed+' media asset(s). Audio files are attached to the timeline and included in WebM export.');};reader.readAsDataURL(file);});setNotice('Importing media assets…');};
  const deleteSelected=()=>{if(!clip)return;commit({...project,tracks:project.tracks.map(t=>({...t,clips:t.clips.filter(c=>c.id!==clip.id)}))});if(assets[clip.id])setAssets(current=>{const next={...current};delete next[clip.id];return next;});setSelected('');};
  const setTransformAtPlayhead=(patch:Partial<Transform>)=>{if(!clip)return;const localTime=Math.max(0,Math.min(clip.duration,time-clip.start));const frames=clip.keyframes?.length?[...clip.keyframes]:[{...DEFAULT_TRANSFORM,id:uid(),time:0}];const current=sampleTransform(frames,localTime);const next={...current,...patch};updateClip(clip.id,{keyframes:upsertKeyframe(frames,{...next,id:uid(),time:localTime})});};
  const addKeyframe=()=>{if(!clip)return;setTransformAtPlayhead({});setNotice('Transform keyframe added at '+Math.max(0,time-clip.start).toFixed(2)+'s.');};
  const selectedTransform=clip?sampleTransform(clip.keyframes??[],Math.max(0,Math.min(clip.duration,time-clip.start))):sampleTransform();
  const applyMotionPreset=(preset:MotionPreset)=>{if(!clip)return;const isCharacter=project.tracks.some(track=>track.kind==='character'&&track.clips.some(item=>item.id===clip.id));if(!isCharacter){setNotice('Select a character clip before applying a motion preset.');return;}updateClip(clip.id,{keyframes:createMotionPresetKeyframes(clip.duration,preset)});setNotice('Applied '+preset+' motion to '+clip.name+'.');};
  useEffect(()=>{const onKeyDown=(event:KeyboardEvent)=>{const target=event.target as HTMLElement|null;if(target&&(['INPUT','TEXTAREA','SELECT'].includes(target.tagName)||target.isContentEditable))return;if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)redo();else undo();}else if(event.code==='Space'){event.preventDefault();setPlaying(value=>!value);}else if(event.key==='Delete'||event.key==='Backspace'){deleteSelected();}};window.addEventListener('keydown',onKeyDown);return()=>window.removeEventListener('keydown',onKeyDown);},[undo,redo,deleteSelected]);
  const runDirector=()=>{const q=prompt.trim();if(!q)return;const lower=q.toLowerCase();let reply='I could not map that instruction to a supported local edit. Try “add scene”, “add track”, “move selected clip 2 seconds”, or “rename project to …”.';if(lower.includes('add scene')||lower.includes('new scene')){addScene();reply='Added a scene to the timeline.';}else if(lower.includes('add track')){addTrack();reply='Added a new video track.';}else if(lower.includes('move')&&clip){const m=lower.match(/(-?\d+(?:\.\d+)?)/);const amount=m?Number(m[1]):1;moveClip(clip.id,lower.includes('left')||lower.includes('back')?-Math.abs(amount):Math.abs(amount));reply='Moved '+clip.name+' on the timeline.';}else if(lower.includes('rename project')){const name=q.replace(/rename project to/i,'').trim();if(name){commit({...project,name});reply='Project renamed to '+name+'.';}}else if(lower.includes('delete selected')&&clip){deleteSelected();reply='Deleted the selected clip.';}else if(lower.includes('play')){setPlaying(true);reply='Playback started.';}else if(lower.includes('pause')||lower.includes('stop')){setPlaying(false);reply='Playback paused.';}else if(lower.includes('animate')||['walk','bounce','idle','enter','exit','pulse'].some(word=>lower.includes(word))){const preset:MotionPreset=lower.includes('walk')?'walk':lower.includes('bounce')?'bounce':lower.includes('enter')?'enter':lower.includes('exit')?'exit':lower.includes('pulse')?'pulse':'idle';if(clip&&project.tracks.some(track=>track.kind==='character'&&track.clips.some(item=>item.id===clip.id))){applyMotionPreset(preset);reply='Applied '+preset+' motion to '+clip.name+'.';}else reply='Select a character clip first.';}else if(lower.includes('inspect')){reply=clip?'Selected '+clip.name+', starts at '+clip.start+'s and lasts '+clip.duration+'s.':'Select a clip to inspect it.';}setMessages(m=>[...m,'You: '+q,'Director: '+reply]);setPrompt('');};
  const speak=()=>{const text=project.tracks.find(t=>t.kind==='voice')?.clips.map(c=>c.name).join('. ')||project.name;if(!('speechSynthesis'in window)){setNotice('Speech synthesis is not supported in this browser.');return;}window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.rate=1;window.speechSynthesis.speak(utterance);setNotice('Browser text-to-speech started.');};
  const exportVideo=async()=>{const preview=canvasRef.current;if(!preview)return;if(!('MediaRecorder'in window)||!preview.captureStream){setNotice('Video recording is not supported in this browser.');return;}setPlaying(false);let audioContext:AudioContext|undefined;try{const settings=studioDocument?.renderSettings;const fps=settings?.fps??24;const dimensions=getRenderDimensions(settings);const canvas=document.createElement('canvas');canvas.width=dimensions.width;canvas.height=dimensions.height;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Could not create the export canvas.');const videoStream=canvas.captureStream(fps);const audioClips=project.tracks.filter(t=>t.kind==='voice'||t.kind==='music'||t.kind==='sfx').flatMap(t=>t.clips.map(c=>({clip:c,url:assets[c.id]})).filter(item=>!!item.url));if(audioClips.length){audioContext=new AudioContext();await audioContext.resume();const destination=audioContext.createMediaStreamDestination();for(const item of audioClips){try{const response=await fetch(item.url!);const bytes=await response.arrayBuffer();const buffer=await audioContext.decodeAudioData(bytes);const source=audioContext.createBufferSource();source.buffer=buffer;const gain=audioContext.createGain();gain.gain.value=1;source.connect(gain);gain.connect(destination);const offset=Math.max(0,item.clip.start);if(offset<project.duration)source.start(audioContext.currentTime+offset,0,Math.min(buffer.duration,item.clip.duration,project.duration-offset));}catch(error){console.warn('Skipping unreadable audio clip',item.clip.name,error);}}const track=destination.stream.getAudioTracks()[0];if(track)videoStream.addTrack(track);}const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));const recorder=new MediaRecorder(videoStream,mime?{mimeType:mime}:undefined);const chunks:BlobPart[]=[];const duration=Math.min(project.duration,60);let frame=0;let timer=0;recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=()=>{window.clearTimeout(timer);videoStream.getTracks().forEach(t=>t.stop());void audioContext?.close();setNotice('Video recording failed in this browser.');};recorder.onstop=()=>{window.clearTimeout(timer);download(project.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.webm',new Blob(chunks,{type:recorder.mimeType||'video/webm'}),'video/webm');videoStream.getTracks().forEach(t=>t.stop());void audioContext?.close();setNotice(audioClips.length?'WebM export completed with imported audio tracks.':'WebM export completed. Import audio files to include sound.');};const capture=()=>{const current=Math.min(duration,frame/fps);if(studioDocument)drawStudioFrame(ctx,project,studioDocument,current,assets);else drawFrame(ctx,project,current,assets,{width:canvas.width,height:canvas.height});setTime(current);frame+=1;if(current>=duration){recorder.stop();return;}timer=window.setTimeout(capture,1000/fps);};if(studioDocument)drawStudioFrame(ctx,project,studioDocument,0,assets);else drawFrame(ctx,project,0,assets,{width:canvas.width,height:canvas.height});recorder.start();capture();setNotice(audioClips.length?'Recording '+dimensions.width+'×'+dimensions.height+' WebM with '+audioClips.length+' audio clip(s)…':'Recording '+dimensions.width+'×'+dimensions.height+' WebM at '+fps+' FPS…');}catch(error){void audioContext?.close();setNotice(error instanceof Error?'Could not start export: '+error.message:'Could not start video export.');}};
  const monitorDimensions=getPreviewDimensions(studioDocument?.renderSettings);const outputDimensions=getRenderDimensions(studioDocument?.renderSettings);const outputFps=studioDocument?.renderSettings.fps??24;
  const trackIcon=(kind:Track['kind'])=>kind==='video'?'V':kind==='character'?'C':kind==='voice'?'D':kind==='music'?'M':'S';
  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-icon"><Clapperboard size={19}/></div><div><b>SUPINE<span> STUDIO</span></b><small>2D ANIMATION WORKSPACE</small></div></div><div className="project-name"><i/><select aria-label="Switch project" className="project-switcher" value={activeProjectId} onChange={e=>void projectAction('switch',e.target.value)}>{projectOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small>Autosaved · Rev {project.revision}</small><button className="tiny-icon" title="Create project" onClick={()=>void projectAction('create')}><Plus size={14}/></button><button className="tiny-icon" title="Duplicate project" onClick={()=>void projectAction('duplicate',activeProjectId)}><FileUp size={14}/></button><button className="tiny-icon" title="Delete all projects and project data" onClick={()=>{if(window.confirm('Permanently delete ALL projects and their scenes, characters, media, assets, render jobs and saved data? A clean empty project will be created.'))void projectAction('delete-all');}}><Trash2 size={14}/></button></div><div className="top-actions"><button className="icon-btn" onClick={undo} title="Undo" disabled={!history.length}><Undo2 size={17}/></button><button className="icon-btn" onClick={redo} title="Redo" disabled={!future.length}><Redo2 size={17}/></button><button className="secondary" onClick={()=>projectRef.current?.click()}><FileUp size={15}/> Open</button><button className="secondary" onClick={()=>fileRef.current?.click()}><Upload size={15}/> Import media</button><button className="secondary" onClick={()=>setShowHub(true)}><Sparkles size={15}/> Studio Hub</button><button className="primary" onClick={exportVideo}><Download size={15}/> Render WebM</button><input ref={projectRef} hidden type="file" accept=".json,.supine.json,application/json" onChange={e=>importProject(e.target.files?.[0])}/><input ref={fileRef} hidden type="file" accept="image/*,audio/*" multiple onChange={e=>importAssets(e.target.files)}/></div></header>
    <div className="workspace">
      <aside className="left-panel"><div className="panel-heading">WORKSPACE</div><button className="nav-item active"><Film size={16}/> Editor</button><button className="nav-item" onClick={()=>fileRef.current?.click()}><FolderOpen size={16}/> Asset library</button><button className="nav-item" onClick={()=>setNotice('Character clips are managed on the Characters track.') }><Users size={16}/> Characters</button><button className="nav-item" onClick={addScene}><Layers3 size={16}/> Add scene</button><button className="nav-item" onClick={()=>setNotice('Use the timeline and playback controls to preview animation.') }><Activity size={16}/> Animation</button><div className="assets-heading">PROJECT ASSETS <button className="tiny-icon" onClick={()=>fileRef.current?.click()}><Plus size={14}/></button></div>{Object.entries(assets).map(([id,url])=><div className="asset-card" key={id}><img className="asset-image" src={url} alt="Imported asset"/><div><b>{id.slice(0,12)}</b><small>Imported image</small></div></div>)}{!Object.keys(assets).length&&<div className="asset-empty">No imported assets yet</div>}<div className="left-bottom"><div className="storage"><small>PROJECT STORAGE</small><b>{Object.keys(assets).length} imported assets</b><div className="meter"><i style={{width:Math.min(100,Object.keys(assets).length*8)+'%'}}/></div></div><button className="nav-item" onClick={exportProject}><Save size={16}/> Save project file</button><button className="nav-item" onClick={()=>setNotice('Project data and imported image assets are stored in this browser. Export a project file for backup.') }><Settings2 size={16}/> Storage settings</button></div></aside>
      <main className="editor"><div className="editor-toolbar"><div className="tool-group"><button className="tool active"><MousePointer2 size={15}/></button><button className="tool" onClick={deleteSelected} title="Delete selected clip"><Scissors size={15}/></button><button className="tool" onClick={addTrack}><Layers3 size={14}/></button></div><div className="crumb">EDITOR <span>/</span> TIMELINE</div><div className="tool-group"><button className="tool" onClick={()=>setZoom(z=>Math.max(.5,z-.25))}><ZoomOut size={15}/></button><span className="zoom-label">{Math.round(zoom*100)}%</span><button className="tool" onClick={()=>setZoom(z=>Math.min(2,z+.25))}><ZoomIn size={15}/></button></div></div>
        <section className="preview-area"><div className="preview-head"><span>PROGRAM MONITOR</span><span>{outputDimensions.width} × {outputDimensions.height} · {outputFps} FPS</span></div><div className="preview-stage"><canvas ref={canvasRef} width={monitorDimensions.width} height={monitorDimensions.height} className="preview-canvas"/></div><div className="transport"><span className="timecode">{new Date(time*1000).toISOString().slice(14,19)} / {project.duration}s</span><div><button className="tool" onClick={speak} title="Speak voice track"><AudioLines size={15}/></button><button className="play-btn" onClick={()=>setPlaying(p=>!p)}>{playing?<Pause size={17}/>:<Play size={17} fill="currentColor"/>}</button></div><input aria-label="Timeline position" type="range" min="0" max={project.duration} step=".1" value={time} onChange={e=>{setPlaying(false);setTime(Number(e.target.value));}}/></div></section>
        <section className="timeline"><div className="timeline-header"><div className="timeline-title">TIMELINE <span>· {project.tracks.length} TRACKS</span></div><div className="timeline-actions"><button className="small-btn" onClick={addScene}><Plus size={13}/> Add scene</button><button className="small-btn" onClick={addTrack}><Plus size={13}/> Add track</button></div></div><div className="tracks-scroll"><div className="ruler-wrap" style={{minWidth:116+project.duration*scale}}><div className="track-label-spacer"/><div className="ruler" style={{minWidth:project.duration*scale}}>{Array.from({length:Math.ceil(project.duration/5)+1},(_,i)=><span key={i} style={{left:i*5*scale}}>{String(i*5).padStart(2,'0')}s</span>)}</div></div><div className="track-list" style={{minWidth:116+project.duration*scale}}>{project.tracks.map(track=><div className="track-row" key={track.id}><div className="track-label"><span className={'track-type '+track.kind}>{trackIcon(track.kind)}</span><span>{track.name}</span></div><div className="track-lane">{track.clips.map(c=><button key={c.id} className={'clip '+(selected===c.id?'selected':'')} onClick={()=>{setSelected(c.id);setTime(c.start);}} style={{left:c.start*scale,width:Math.max(34,c.duration*scale),background:c.color}}><span>{c.name}</span></button>)}</div></div>)}</div></div><div className="timeline-foot"><span>Playhead {time.toFixed(1)}s</span><span>Revision {project.revision} · Autosave enabled</span></div></section>
      </main>
      <aside className="right-panel"><div className="right-tabs"><button className={activeTab==='director'?'selected':''} onClick={()=>setActiveTab('director')}>AI DIRECTOR</button><button className={activeTab==='inspector'?'selected':''} onClick={()=>setActiveTab('inspector')}>INSPECTOR</button></div>{activeTab==='director'?<><div className="ai-intro"><div className="ai-avatar"><Sparkles size={19}/></div><div><b>Animation Director</b><small>{mcpLive?'Live MCP sync active':'Local command assistant'}</small></div><span className="status-pill">{mcpLive?'LIVE':'LOCAL'}</span></div>{mcpEvents.length>0&&<div className="suggestions"><span>LIVE MCP ACTIVITY</span>{mcpEvents.slice(0,5).map(ev=><div key={ev.id} style={{fontSize:11,opacity:.85,padding:'2px 0'}}><b>{ev.time}</b> · {ev.message}</div>)}</div>}<div className="chat-log">{messages.map((m,i)=><div key={i} className={m.startsWith('You:')?'chat-user':'chat-assistant'}>{m}</div>)}</div><div className="suggestions"><span>SUPPORTED COMMANDS</span><button onClick={()=>setPrompt('Add scene')}>Add a scene</button><button onClick={()=>setPrompt('Move selected clip 2 seconds')}>Move selected clip 2 seconds</button><button onClick={()=>setPrompt('Inspect selected clip')}>Inspect selection</button><button onClick={()=>setPrompt('Rename project to My Animation')}>Rename project</button></div><div className="chat-compose"><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();runDirector();}}} placeholder="Tell the director what to change…"/><div><small><Sparkles size={12}/> Local project commands</small><button className="primary" onClick={runDirector}><WandSparkles size={15}/> Run</button></div></div></>:<div className="inspector"><div className="inspector-title">SELECTION INSPECTOR</div>{clip?<><b>{clip.name}</b><label>Clip name<input value={clip.name} onChange={e=>updateClip(clip.id,{name:e.target.value})}/></label><label>Start (seconds)<input type="number" min="0" max={project.duration} step=".1" value={clip.start} onChange={e=>updateClip(clip.id,{start:Math.max(0,Number(e.target.value))})}/></label><label>Duration (seconds)<input type="number" min=".1" max={project.duration} step=".1" value={clip.duration} onChange={e=>updateClip(clip.id,{duration:Math.max(.1,Number(e.target.value))})}/></label><div className="inspector-title">TRANSFORM KEYFRAMES</div><div className="property"><span>Keyframes</span><b>{clip.keyframes?.length??0}</b></div><button className="secondary full-btn" onClick={addKeyframe}><Plus size={14}/> Add keyframe at playhead</button><div className="inspector-title">MOTION PRESETS</div><div className="motion-presets">{(['idle','bounce','walk','enter','exit','pulse'] as MotionPreset[]).map(preset=><button key={preset} className="small-btn" onClick={()=>applyMotionPreset(preset)}>{preset}</button>)}</div><label>Horizontal offset<input type="number" min="-2" max="2" step=".05" value={Number(selectedTransform.x.toFixed(2))} onChange={e=>setTransformAtPlayhead({x:Number(e.target.value)})}/></label><label>Vertical offset<input type="number" min="-2" max="2" step=".05" value={Number(selectedTransform.y.toFixed(2))} onChange={e=>setTransformAtPlayhead({y:Number(e.target.value)})}/></label><label>Scale<input type="number" min=".05" max="10" step=".05" value={Number(selectedTransform.scale.toFixed(2))} onChange={e=>setTransformAtPlayhead({scale:Math.max(.05,Number(e.target.value))})}/></label><label>Scale X (squash)<input type="number" min=".2" max="3" step=".05" value={Number((selectedTransform.scaleX??1).toFixed(2))} onChange={e=>setTransformAtPlayhead({scaleX:Math.max(.2,Math.min(3,Number(e.target.value)))})}/></label><label>Scale Y (stretch)<input type="number" min=".2" max="3" step=".05" value={Number((selectedTransform.scaleY??1).toFixed(2))} onChange={e=>setTransformAtPlayhead({scaleY:Math.max(.2,Math.min(3,Number(e.target.value)))})}/></label><label>Rotation (degrees)<input type="number" min="-3600" max="3600" step="1" value={Number(selectedTransform.rotation.toFixed(1))} onChange={e=>setTransformAtPlayhead({rotation:Number(e.target.value)})}/></label><label>Opacity<input type="number" min="0" max="1" step=".05" value={Number(selectedTransform.opacity.toFixed(2))} onChange={e=>setTransformAtPlayhead({opacity:Math.max(0,Math.min(1,Number(e.target.value)))})}/></label><div className="keyframe-list">{(clip.keyframes??[]).map(frame=><button key={frame.id} className="small-btn" onClick={()=>setTime(Math.min(project.duration,clip.start+frame.time))}>{frame.time.toFixed(2)}s</button>)}</div><div className="property"><span>Manual protection</span><b>{clip.protected?'ON':'OFF'}</b></div><div className="nudge-row"><button onClick={()=>moveClip(clip.id,-1)}>− Move 1s</button><button onClick={()=>moveClip(clip.id,1)}>Move +1s</button></div><button className="danger-btn" onClick={deleteSelected}><Trash2 size={14}/> Delete clip</button></>:<small>Select a timeline clip to edit its properties.</small>}<div className="inspector-title">PROJECT</div><label>Project name<input value={project.name} onChange={e=>commit({...project,name:e.target.value})}/></label><label>Duration (seconds)<input type="number" min="10" max="600" value={project.duration} onChange={e=>resizeProject(Number(e.target.value))}/></label><button className="secondary full-btn" onClick={exportProject}><Download size={14}/> Export project JSON</button></div>}</aside>
    </div><footer className="statusbar"><span><i/> {mcpLive?`MCP LIVE · rev ${project.revision}`:'LOCAL PRODUCTION MODE'}</span><span>{notice}</span><span><Mic2 size={13}/> Browser TTS available</span></footer>
    {showHub&&<StudioWorkbench projectName={project.name} project={project} onProjectChange={handleHubProjectChange} onClose={()=>setShowHub(false)}/>}
  </div>;
}
