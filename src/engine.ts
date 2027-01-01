import type { Clip, StudioProject, TrackKind } from './project';

export type RenderOptions = { width?: number; height?: number; onAssetReady?: () => void };
type ActiveClip = Clip & { kind: TrackKind };
const imageCache = new Map<string, HTMLImageElement>();
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function drawFrame(ctx: CanvasRenderingContext2D, project: StudioProject, time: number, assets: Record<string, string>, options: RenderOptions = {}) {
  const width = options.width ?? ctx.canvas.width;
  const height = options.height ?? ctx.canvas.height;
  const t = clamp(Number.isFinite(time) ? time : 0, 0, project.duration);
  ctx.clearRect(0, 0, width, height);

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#83b5c1'); sky.addColorStop(.58, '#e4d0a0'); sky.addColorStop(.59, '#5b854e'); sky.addColorStop(1, '#1e4935');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffe4a0'; ctx.beginPath(); ctx.arc(width*.76, height*.19, width*.055, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#527d4c'; ctx.beginPath(); ctx.ellipse(width*.3,height*.65,width*.62,height*.2,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#315c3e'; ctx.beginPath(); ctx.ellipse(width*.83,height*.72,width*.62,height*.24,0,0,Math.PI*2); ctx.fill();

  const active: ActiveClip[] = project.tracks.flatMap(track => track.clips
    .filter(clip => t >= clip.start && t < clip.start + clip.duration)
    .map(clip => ({ ...clip, kind: track.kind })));
  const character = active.find(c => c.kind === 'character');
  const assetUrl = character ? assets[character.id] : undefined;
  const bob = Math.sin(t*2.4)*height*.008;

  if (assetUrl) {
    let img = imageCache.get(assetUrl);
    if (!img) {
      img = new Image();
      imageCache.set(assetUrl, img);
      img.onload = () => options.onAssetReady?.();
      img.onerror = () => imageCache.delete(assetUrl);
      img.src = assetUrl;
    }
    if (img.complete && img.naturalWidth > 0) {
      const maxW = width*.46, maxH = height*.42;
      const ratio = Math.min(maxW/img.naturalWidth, maxH/img.naturalHeight);
      const w = img.naturalWidth*ratio, h = img.naturalHeight*ratio;
      ctx.drawImage(img, (width-w)/2, height*.57-h, w, h);
    } else {
      ctx.font = `${Math.round(width*.2)}px system-ui`; ctx.textAlign='center'; ctx.fillText('🐒', width*.5, height*.59+bob);
    }
  } else {
    ctx.font = `${Math.round(width*.2)}px system-ui`; ctx.textAlign='center'; ctx.fillText('🐒', width*.5, height*.59+bob);
  }

  const scene = active.filter(c => c.kind === 'video').sort((a,b)=>b.start-a.start)[0];
  if (scene) {
    ctx.fillStyle = 'rgba(13,24,23,.62)'; ctx.fillRect(width*.06,height*.78,width*.88,height*.12);
    ctx.fillStyle = '#fff5dc'; ctx.textAlign='center'; ctx.font = `700 ${Math.round(width*.045)}px system-ui`;
    ctx.fillText(scene.name.toUpperCase(),width*.5,height*.835, width*.82);
  }
  return active;
}

export function makeProjectSnapshot(project: StudioProject, assets: Record<string, string> = {}) {
  return JSON.stringify({ format: 'supine-project', version: 1, exportedAt: new Date().toISOString(), project, assets }, null, 2);
}

export function isStudioProject(value: unknown): value is StudioProject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const p = candidate.project && typeof candidate.project === 'object' ? candidate.project as Record<string, unknown> : candidate;
  if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Number.isFinite(p.duration) || (p.duration as number) <= 0 || !Number.isFinite(p.revision) || !Array.isArray(p.tracks)) return false;
  return p.tracks.every((track: unknown) => {
    if (!track || typeof track !== 'object' || Array.isArray(track)) return false;
    const t = track as Record<string, unknown>;
    if (typeof t.id !== 'string' || typeof t.name !== 'string' || !['video','character','voice','music','sfx'].includes(String(t.kind)) || !Array.isArray(t.clips)) return false;
    return t.clips.every((clip: unknown) => {
      if (!clip || typeof clip !== 'object' || Array.isArray(clip)) return false;
      const c = clip as Record<string, unknown>;
      return typeof c.id === 'string' && typeof c.name === 'string' && Number.isFinite(c.start) && (c.start as number) >= 0 && Number.isFinite(c.duration) && (c.duration as number) > 0 && typeof c.color === 'string';
    });
  });
}

export function clipAt(project: StudioProject, time: number): Clip | undefined {
  return project.tracks.flatMap(t => t.clips).find(c => time >= c.start && time < c.start + c.duration);
}
