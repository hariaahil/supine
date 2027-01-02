import type { StudioDocument, CharacterAsset } from './types';
import { sampleTransform } from '../animation';
import { sampleCamera } from './sceneEngine';
import { sampleBonePose } from './rigAnimation';

export interface PreviewFrame {
  index: number;
  time: number;
  width: number;
  height: number;
  mimeType: 'image/svg+xml';
  dataUrl: string;
}
export function getPreviewCharacterBaseX(index: number, count: number) {
  if (count <= 1) return 0.5;
  if (count === 2) return index === 0 ? 0.34 : 0.66;
  return 0.2 + (index / (count - 1)) * 0.6;
}

export function getPreviewCharacterX(baseX: number, offset: number, width: number) {
  return Math.max(width * 0.15, Math.min(width * 0.85, width * (baseX + offset * 0.25)));
}

export function getPreviewPropTop(y: number, size: number) {
  return y - size / 2;
}

export interface AnimationPreview {
  start: number;
  end: number;
  fps: number;
  duration: number;
  width: number;
  height: number;
  frames: PreviewFrame[];
  contactSheet: { width: number; height: number; columns: number; rows: number; mimeType: 'image/svg+xml'; dataUrl: string };
  sceneIds: string[];
  characterIds: string[];
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const data = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const palettes: Record<string, [string,string,string]> = {
  day: ['#83b5c1','#e4d0a0','#527d4c'], dawn: ['#457b9d','#f4a261','#3d6e57'],
  sunset: ['#3d348b','#f7b267','#4a4e69'], night: ['#0d1b2a','#1b263b','#162c2b'],
};
function sceneAt(doc: StudioDocument, time: number) {
  const clips = doc.project.tracks.find(t => t.kind === 'video')?.clips ?? [];
  const active = clips.filter(c => time >= c.start && time < c.start + c.duration).sort((a,b)=>b.start-a.start)[0];
  const scene = doc.scenes.find(s => s.id === active?.id)
    ?? doc.scenes.find(s => s.shots.some(sh => time >= sh.start && time < sh.start + sh.duration));
  const localTime = time - (active?.start ?? 0);
  const shot = scene?.shots.filter(sh => localTime >= sh.start && localTime < sh.start + sh.duration).sort((a,b)=>b.start-a.start)[0];
  return { scene, shot, localTime };
}
function assetUrl(doc: StudioDocument, id?: string) {
  if (!id) return undefined;
  const a = doc.assets.find(item => item.id === id);
  return a?.dataUrl ?? a?.url;
}
function renderFrame(doc: StudioDocument, time: number, width: number, height: number) {
  const { scene, shot, localTime } = sceneAt(doc, time);
  const [sky, horizon, ground] = palettes[scene?.timeOfDay ?? 'day'] ?? palettes.day;
  const bg = assetUrl(doc, scene?.backgroundAssetId);
  const camera = shot ? sampleCamera(shot.cameraKeyframes, localTime - shot.start) : undefined;
  const cameraTransform = camera
    ? `translate(${width/2 + camera.x*width} ${height/2 + camera.y*height}) rotate(${camera.rotation}) scale(${clamp(camera.zoom,.5,3)}) translate(${-width/2} ${-height/2})`
    : '';
  const sceneBg = bg
    ? `<image href="${bg}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`
    : `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#sky)"/><circle cx="${width*.78}" cy="${height*.17}" r="${Math.min(width,height)*.055}" fill="${scene?.timeOfDay==='night'?'#e8e9e5':'#ffe3a0'}"/><path d="M0 ${height*.72} Q${width*.25} ${height*.60} ${width*.5} ${height*.72} T${width} ${height*.70} V${height} H0Z" fill="${ground}"/>`;
  const props = (scene?.props ?? []).map(p => {
    const src = assetUrl(doc,p.assetId);
    const x = width*(.5+p.x), y = height*(.55+p.y), size = Math.min(width,height)*.25*clamp(p.scale,.2,4);
    return src ? `<image href="${src}" x="${x-size/2}" y="${getPreviewPropTop(y,size)}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" transform="rotate(${p.rotation} ${x} ${y})"/>`
      : `<g transform="translate(${x} ${y}) rotate(${p.rotation})"><rect x="-18" y="-26" width="36" height="32" rx="5" fill="#c7a45d" stroke="#583e35" stroke-width="3"/><title>${esc(p.name)}</title></g>`;
  }).join('');
  const characterTrack = doc.project.tracks.find(t => t.kind === 'character')?.clips ?? [];
  const sceneChars = (scene?.characterIds ?? []).map(id => doc.characters.find(c=>c.id===id)).filter((c):c is CharacterAsset=>!!c);
  const activeClips = characterTrack.filter(c=>time>=c.start&&time<c.start+c.duration);
  const visible = sceneChars.filter(ch=>activeClips.length===0||activeClips.some(c=>c.name.toLowerCase().includes(ch.name.toLowerCase())||ch.name.toLowerCase().includes(c.name.toLowerCase())));
  const chars = visible.length ? visible : sceneChars;
  const characters = chars.map((ch,i) => {
    const clip = [...activeClips].sort((a,b)=>b.start-a.start).find(c=>c.name.toLowerCase().includes(ch.name.toLowerCase())||ch.name.toLowerCase().includes(c.name.toLowerCase()));
    const ct = clip ? clamp(time-clip.start,0,clip.duration) : 0;
    const transform = clip ? sampleTransform(clip.keyframes,ct) : sampleTransform();
    const bones = clip ? sampleBonePose(clip.boneKeyframes ?? [],ct) : {};
    const baseX=getPreviewCharacterBaseX(i,chars.length);
    const x=getPreviewCharacterX(baseX,transform.x,width);
    const y=height*.70+transform.y*height;
    const scale=clamp(transform.scale,.45,2.4)*Math.min(width,height)/560;
    const cel = (id:string) => assetUrl(doc,`cel-${ch.id}-${id}`);
    const layers = { legs:cel('legs'), torso:cel('torso'), arms:cel('arms'), neck:cel('neck'), head:cel('head') };
    const hasCels = Object.values(layers).every(Boolean);
    const angle=(id:string)=>Number((bones as Record<string,number>)[id]??0);
    const k=scale*250;
    const image=(src:string|undefined,pivotX:number,pivotY:number,rotation:number)=>src?`<image href="${src}" x="-${pivotX*k/1024}" y="-${pivotY*k/1024}" width="${k}" height="${k}" transform="translate(${pivotX*k/1024} ${pivotY*k/1024}) rotate(${rotation}) translate(${-pivotX*k/1024} ${-pivotY*k/1024})"/>`:'';
    const art = hasCels
      ? image(layers.legs,512,900,(angle('legL')+angle('legR'))/2)
        + image(layers.torso,512,610,angle('hips')+angle('torso'))
        + image(layers.arms,512,670,(angle('armL')+angle('armR')+angle('forearmL')+angle('forearmR'))/4)
        + image(layers.neck,512,560,angle('neck')) + image(layers.head,512,380,angle('head'))
      : ch.views.front ? `<image href="${ch.views.front}" x="-125" y="-210" width="250" height="420" preserveAspectRatio="xMidYMid meet"/>` : '';
    return `<g transform="translate(${x} ${y}) scale(${scale})"><ellipse cy="5" rx="48" ry="10" fill="#182028" opacity=".2"/>${art}</g>`;
  }).join('');
  const title = shot?.title ? `<rect x="${width*.06}" y="${height*.90}" width="${width*.88}" height="${height*.065}" rx="8" fill="#0a0f14" opacity=".6"/><text x="${width/2}" y="${height*.95}" text-anchor="middle" fill="white" font-size="${Math.round(width*.035)}" font-weight="700">${esc(shot.title)}</text>` : '';
  const vfx = (scene?.vfx ?? []).filter(v=>time>=v.start&&time<v.start+v.duration).map(v=>v.type==='glow'||v.type==='magic'? `<circle cx="${width/2}" cy="${height/2}" r="${width*.35}" fill="${v.color??'#ffdc82'}" opacity="${clamp(v.intensity,0,1)*.22}" filter="url(#glow)"/>`:'').join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><radialGradient id="glow"><stop stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>${sceneBg}<g transform="${cameraTransform}">${props}${characters}${vfx}${title}</g></svg>`;
}
export function renderAnimationPreview(doc: StudioDocument, args: { time?: number; start?: number; end?: number; fps?: number; maxFrames?: number } = {}): AnimationPreview {
  const duration = Math.max(0,doc.project.duration);
  const start = clamp(Number(args.start ?? args.time ?? 0),0,duration);
  const end = clamp(Number(args.end ?? start),start,duration);
  const fps = clamp(Math.round(Number(args.fps ?? 1)),1,24);
  const maxFrames = clamp(Math.round(Number(args.maxFrames ?? 12)),1,24);
  const width = doc.renderSettings.aspectRatio==='9:16'?540:doc.renderSettings.aspectRatio==='1:1'?720:960;
  const height = doc.renderSettings.aspectRatio==='9:16'?960:doc.renderSettings.aspectRatio==='1:1'?720:540;
  const interval = 1/fps;
  const times:number[] = [];
  if (end === start) times.push(start);
  else for(let t=start; t<end-1e-7 && times.length<maxFrames;t+=interval) times.push(Number(t.toFixed(4)));
  if (times.length<maxFrames && end>start && (!times.length || Math.abs(times[times.length-1]-end)>1e-5)) times.push(end);
  const frames = times.map((time,index)=>({index,time,width,height,mimeType:'image/svg+xml' as const,dataUrl:data(renderFrame(doc,time,width,height))}));
  const columns=Math.min(3,Math.max(1,Math.ceil(Math.sqrt(frames.length))));
  const rows=Math.ceil(frames.length/columns), thumbW=320, thumbH=Math.round(thumbW*height/width);
  const tiles=frames.map((f,i)=>`<g transform="translate(${(i%columns)*thumbW} ${Math.floor(i/columns)*thumbH})"><image href="${f.dataUrl}" x="0" y="0" width="${thumbW}" height="${thumbH}"/><rect x="5" y="5" width="90" height="22" rx="4" fill="#111" opacity=".75"/><text x="12" y="21" fill="#fff" font-size="13">${f.time.toFixed(2)}s</text></g>`).join('');
  const sheetWidth=columns*thumbW,sheetHeight=rows*thumbH;
  return {start,end,fps,duration,width,height,frames,contactSheet:{width:sheetWidth,height:sheetHeight,columns,rows,mimeType:'image/svg+xml',dataUrl:data(`<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidth}" height="${sheetHeight}" viewBox="0 0 ${sheetWidth} ${sheetHeight}">${tiles}</svg>`)},sceneIds:[...new Set(frames.map(f=>sceneAt(doc,f.time).scene?.id).filter((id):id is string=>!!id))],characterIds:[...new Set(frames.flatMap(f=>sceneAt(doc,f.time).scene?.characterIds??[]))]};
}
