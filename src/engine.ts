import type { Clip, StudioProject } from './project';

export type RenderOptions = { width?: number; height?: number; time?: number };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function drawFrame(ctx: CanvasRenderingContext2D, project: StudioProject, time: number, assets: Record<string, string>, options: RenderOptions = {}) {
  const width = options.width ?? ctx.canvas.width;
  const height = options.height ?? ctx.canvas.height;
  const t = clamp(time, 0, project.duration);
  ctx.clearRect(0, 0, width, height);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#83b5c1'); sky.addColorStop(.58, '#e4d0a0'); sky.addColorStop(.59, '#5b854e'); sky.addColorStop(1, '#1e4935');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffe4a0'; ctx.beginPath(); ctx.arc(width*.76, height*.19, width*.055, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#527d4c'; ctx.beginPath(); ctx.ellipse(width*.3,height*.65,width*.62,height*.2,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#315c3e'; ctx.beginPath(); ctx.ellipse(width*.83,height*.72,width*.62,height*.24,0,0,Math.PI*2); ctx.fill();
  const active = project.tracks.flatMap(track => track.clips.map(clip => ({...clip, kind:track.kind}))).filter(c => t >= c.start && t <= c.start + c.duration);
  const character = active.find(c => c.kind === 'character');
  const assetUrl = character ? assets[character.id] : undefined;
  if (assetUrl) {
    const img = new Image(); img.src = assetUrl;
    try { if (img.complete && img.naturalWidth) ctx.drawImage(img, width*.35, height*.36, width*.3, height*.3); } catch {}
  } else {
    const bob = Math.sin(t*2.4)*height*.008;
    ctx.font = `${Math.round(width*.2)}px system-ui`; ctx.textAlign='center'; ctx.fillText('🐒', width*.5, height*.59+bob);
  }
  const scene = active.find(c => c.kind === 'video');
  if (scene) {
    ctx.fillStyle = 'rgba(13,24,23,.55)'; ctx.fillRect(width*.06,height*.78,width*.88,height*.12);
    ctx.fillStyle = '#fff5dc'; ctx.textAlign='center'; ctx.font = `700 ${Math.round(width*.045)}px system-ui`;
    ctx.fillText(scene.name.toUpperCase(),width*.5,height*.835);
  }
  return active;
}

export function makeProjectSnapshot(project: StudioProject) {
  return JSON.stringify({ format: 'supine-project', version: 1, exportedAt: new Date().toISOString(), project }, null, 2);
}

export function isStudioProject(value: unknown): value is StudioProject {
  if (!value || typeof value !== 'object') return false;
  const p = (value as {project?: unknown}).project ?? value;
  return !!p && typeof p === 'object' && typeof (p as StudioProject).id === 'string' && Array.isArray((p as StudioProject).tracks);
}

export function clipAt(project: StudioProject, time: number): Clip | undefined {
  return project.tracks.flatMap(t => t.clips).find(c => time >= c.start && time <= c.start + c.duration);
}
