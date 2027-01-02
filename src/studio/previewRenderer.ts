import type { StudioDocument, CharacterAsset } from './types';
import { sampleTransform } from '../animation';
import { sampleCamera } from './sceneEngine';
import { sampleBonePose, sampleFacialState, computeSecondaryLag } from './rigAnimation';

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
  const sequenceFrame = scene?.frameSequence?.filter(frame => frame.time <= localTime + 1e-7).at(-1) ?? scene?.frameSequence?.[0];
  const bg = assetUrl(doc, sequenceFrame?.assetId ?? scene?.backgroundAssetId);
  const camera = shot ? sampleCamera(shot.cameraKeyframes, localTime - shot.start) : undefined;
  const cameraTransform = camera
    ? `translate(${width/2 + camera.x*width} ${height/2 + camera.y*height}) rotate(${camera.rotation}) scale(${clamp(camera.zoom,.5,3)}) translate(${-width/2} ${-height/2})`
    : '';
  const sceneBg = bg
    ? `<image href="${bg}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`
    : `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#sky)"/><circle cx="${width*.78}" cy="${height*.17}" r="${Math.min(width,height)*.055}" fill="${scene?.timeOfDay==='night'?'#e8e9e5':'#ffe3a0'}"/><path d="M0 ${height*.72} Q${width*.25} ${height*.60} ${width*.5} ${height*.72} T${width} ${height*.70} V${height} H0Z" fill="${ground}"/>`;
  // A frameSequence contains complete, already-composited frames. Do not redraw
  // editable foreground props or characters over those pixels.
  const props = sequenceFrame ? '' : (scene?.props ?? []).map(p => {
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
  const characters = sequenceFrame ? '' : chars.map((ch,i) => {
    const clip = [...activeClips].sort((a,b)=>b.start-a.start).find(c=>c.name.toLowerCase().includes(ch.name.toLowerCase())||ch.name.toLowerCase().includes(c.name.toLowerCase()));
    const ct = clip ? clamp(time-clip.start,0,clip.duration) : 0;
    const transform = clip ? sampleTransform(clip.keyframes,ct) : sampleTransform();
    const bones = clip ? sampleBonePose(clip.boneKeyframes ?? [],ct) : {};
    const face = clip ? sampleFacialState(clip.facialKeyframes ?? [], ct, { ...ch.rig.facial }) : { ...ch.rig.facial };
    const prevTr = clip ? sampleTransform(clip.keyframes, Math.max(0, ct - 0.05)) : transform;
    const velocityX = (transform.x - prevTr.x) / 0.05;
    const sway = computeSecondaryLag(time, velocityX, 1.05, 0.35);
    const sx = clamp(transform.scaleX ?? 1, 0.5, 1.8);
    const sy = clamp(transform.scaleY ?? 1, 0.5, 1.8);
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
    const costume = ch.costumes.find(c => c.id === ch.activeCostumeId) ?? ch.costumes[0];
    const primary = costume?.primaryColor ?? '#d9534f';
    const secondary = costume?.secondaryColor ?? '#2c3548';
    const accent = costume?.accentColor ?? '#f4b942';
    const ink = '#1d1822';
    const blink = clamp(face.blink, 0, 1);
    const eyeRy = Math.max(1.2, 9.5 * (1 - blink));
    const pxL = -13.5 + clamp(face.eyeDirX, -1, 1) * 3.8;
    const pxR = 14.5 + clamp(face.eyeDirX, -1, 1) * 3.8;
    const py = -5 + clamp(face.eyeDirY, -1, 1) * 3.2;
    const eyes = blink < 0.72
      ? `<circle cx="${pxL}" cy="${py}" r="3.8" fill="#2e4e7a"/><circle cx="${pxR}" cy="${py}" r="3.8" fill="#2e4e7a"/><circle cx="${pxL}" cy="${py}" r="1.9" fill="${ink}"/><circle cx="${pxR}" cy="${py}" r="1.9" fill="${ink}"/><circle cx="${pxL-1.3}" cy="${py-1.4}" r="1.3" fill="#fff"/><circle cx="${pxR-1.3}" cy="${py-1.4}" r="1.3" fill="#fff"/>`
      : '';
    const mouthOpen = clamp(face.mouthOpen, 0, 1);
    const smile = clamp(face.mouthSmile, -1, 1);
    const mouth = mouthOpen > 0.1 || (face.viseme !== 'rest' && face.viseme !== 'M')
      ? `<ellipse cx="0" cy="21" rx="${face.viseme === 'O' || face.viseme === 'U' ? 6.5 : 9 + mouthOpen * 3}" ry="${3.5 + Math.max(mouthOpen, face.jawDrop) * 7.5}" fill="#5c1f29" stroke="${ink}" stroke-width="2.4"/>`
      : `<path d="M-10 ${21 + (smile > 0 ? -1 : 1)} Q0 ${23 + smile * 7} 10 ${21 + (smile > 0 ? -1 : 1)}" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`;
    const rigSvg = `<g>
      <g transform="translate(-15 -62) rotate(${angle('legL')})"><rect x="-10" y="0" width="20" height="43" rx="8" fill="${secondary}" stroke="${ink}" stroke-width="2.6"/><g transform="translate(0 41) rotate(${angle('shinL')})"><rect x="-9" y="0" width="18" height="37" rx="7" fill="${primary}" stroke="${ink}" stroke-width="2.6"/><ellipse cx="-8" cy="43" rx="20" ry="7.5" fill="#242938" stroke="${ink}" stroke-width="2.6"/></g></g>
      <g transform="translate(15 -62) rotate(${angle('legR')})"><rect x="-10" y="0" width="20" height="43" rx="8" fill="${secondary}" stroke="${ink}" stroke-width="2.6"/><g transform="translate(0 41) rotate(${angle('shinR')})"><rect x="-9" y="0" width="18" height="37" rx="7" fill="${primary}" stroke="${ink}" stroke-width="2.6"/><ellipse cx="8" cy="43" rx="20" ry="7.5" fill="#242938" stroke="${ink}" stroke-width="2.6"/></g></g>
      <g transform="translate(0 -64) rotate(${angle('hips')})">
        <rect x="-34" y="-12" width="68" height="35" rx="12" fill="${secondary}" stroke="${ink}" stroke-width="2.6"/>
        <g transform="translate(0 -20) rotate(${angle('torso')})">
          <path d="M-8 -76 Q-32 -58 -44 -34 L-30 -30 Q-20 -54 2 -70 Z" fill="${accent}" stroke="${ink}" stroke-width="2.6" transform="rotate(${(sway * 0.9).toFixed(2)} -8 -76)"/>
          <path d="M-30 -85 Q-42 -80 -40 -55 L-34 12 Q0 25 34 12 L40 -55 Q42 -80 30 -85 Z" fill="${primary}" stroke="${ink}" stroke-width="2.8"/>
          <rect x="-28" y="-86" width="56" height="15" rx="7" fill="${accent}" stroke="${ink}" stroke-width="2.6"/>
          <g transform="translate(-30 -72) rotate(${angle('armL') || -8})"><line x1="0" y1="0" x2="0" y2="31" stroke="${ink}" stroke-width="18.5" stroke-linecap="round"/><line x1="0" y1="0" x2="0" y2="31" stroke="${primary}" stroke-width="14" stroke-linecap="round"/><g transform="translate(0 31) rotate(${angle('forearmL') || 12})"><line x1="0" y1="0" x2="0" y2="30" stroke="${ink}" stroke-width="15.2" stroke-linecap="round"/><line x1="0" y1="0" x2="0" y2="30" stroke="${primary}" stroke-width="11.2" stroke-linecap="round"/><ellipse cx="0" cy="35" rx="5" ry="6.2" fill="#ecc098" stroke="${ink}" stroke-width="2.4"/></g></g>
          <g transform="translate(30 -72) rotate(${angle('armR') || 8})"><line x1="0" y1="0" x2="0" y2="31" stroke="${ink}" stroke-width="18.5" stroke-linecap="round"/><line x1="0" y1="0" x2="0" y2="31" stroke="${primary}" stroke-width="14" stroke-linecap="round"/><g transform="translate(0 31) rotate(${angle('forearmR') || -12})"><line x1="0" y1="0" x2="0" y2="30" stroke="${ink}" stroke-width="15.2" stroke-linecap="round"/><line x1="0" y1="0" x2="0" y2="30" stroke="${primary}" stroke-width="11.2" stroke-linecap="round"/><ellipse cx="0" cy="35" rx="5" ry="6.2" fill="#ecc098" stroke="${ink}" stroke-width="2.4"/></g></g>
        </g>
      </g>
      <rect x="-9" y="-91" width="18" height="24" rx="6" fill="#ecc098" stroke="${ink}" stroke-width="2.4"/>
      <g transform="translate(0 -111) rotate(${(angle('neck') + angle('head') + face.headTilt).toFixed(2)})">
        <ellipse cx="-35" cy="2" rx="6" ry="10" fill="#c68a65" stroke="${ink}" stroke-width="2.4"/>
        <ellipse cx="35" cy="2" rx="6" ry="10" fill="#c68a65" stroke="${ink}" stroke-width="2.4"/>
        <ellipse cx="0" cy="0" rx="33" ry="41" fill="#ecc098" stroke="${ink}" stroke-width="2.8"/>
        <path d="M-35 -6 Q-43 -50 -4 -50 Q29 -54 38 -15 L28 -4 Q13 -24 2 -16 Q-14 -27 -25 -6 Z" fill="#24202a" stroke="${ink}" stroke-width="2.6" transform="rotate(${(sway * 0.14).toFixed(2)})"/>
        <ellipse cx="-14" cy="-5" rx="7.5" ry="${eyeRy.toFixed(2)}" fill="#fff" stroke="${ink}" stroke-width="2.2"/>
        <ellipse cx="14" cy="-5" rx="7.5" ry="${eyeRy.toFixed(2)}" fill="#fff" stroke="${ink}" stroke-width="2.2"/>
        ${eyes}
        <path d="M-22 ${(-19 - face.browLeft * 5).toFixed(2)} Q-14 ${(-22 - face.browLeft * 6).toFixed(2)} -6 ${(-18 + face.browLeft * 2.5).toFixed(2)}" fill="none" stroke="#24202a" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M6 ${(-18 + face.browRight * 2.5).toFixed(2)} Q14 ${(-22 - face.browRight * 6).toFixed(2)} 22 ${(-19 - face.browRight * 5).toFixed(2)}" fill="none" stroke="#24202a" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M0 -1 L-2.5 9 L3 10.5" fill="none" stroke="#c68a65" stroke-width="2.2" stroke-linecap="round"/>
        ${mouth}
      </g>
    </g>`;
    const art = hasCels
      ? image(layers.legs,512,900,(angle('legL')+angle('legR'))/2)
        + image(layers.torso,512,610,angle('hips')+angle('torso'))
        + image(layers.arms,512,670,(angle('armL')+angle('armR')+angle('forearmL')+angle('forearmR'))/4)
        + image(layers.neck,512,560,angle('neck')) + image(layers.head,512,380,angle('head'))
      : ch.views.front ? `<image href="${ch.views.front}" x="-125" y="-210" width="250" height="420" preserveAspectRatio="xMidYMid meet"/>` : rigSvg;
    return `<g transform="translate(${x} ${y}) scale(${(scale * sx).toFixed(4)} ${(scale * sy).toFixed(4)})"><ellipse cy="5" rx="48" ry="10" fill="#182028" opacity=".2"/>${art}</g>`;
  }).join('');
  // Shot titles are editor metadata, never burned into the artwork frame.
  const title = '';
  const vfx = (scene?.vfx ?? []).filter(v=>time>=v.start&&time<v.start+v.duration).map(v=>v.type==='glow'||v.type==='magic'? `<circle cx="${width/2}" cy="${height/2}" r="${width*.35}" fill="${v.color??'#ffdc82'}" opacity="${clamp(v.intensity,0,1)*.22}" filter="url(#glow)"/>`:'').join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><radialGradient id="glow"><stop stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><g transform="${cameraTransform}">${sceneBg}${props}${characters}${vfx}${title}</g></svg>`;
}
export function renderAnimationPreview(doc: StudioDocument, args: { time?: number; start?: number; end?: number; fps?: number; maxFrames?: number } = {}): AnimationPreview {
  const duration = Math.max(0,doc.project.duration);
  const start = clamp(Number(args.start ?? args.time ?? 0),0,duration);
  const end = clamp(Number(args.end ?? start),start,duration);
  const fps = clamp(Math.round(Number(args.fps ?? 1)),1,24);
  const maxFrames = clamp(Math.round(Number(args.maxFrames ?? 12)),1,240);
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
