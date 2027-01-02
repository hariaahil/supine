import type { Clip, StudioProject, TrackKind } from './project';
import { sampleTransform } from './animation';
import { sampleBonePose, sampleFacialState } from './studio/rigAnimation';
import type { FacialRigState } from './studio/types';

export type RenderOptions = { width?: number; height?: number; onAssetReady?: () => void };
type ActiveClip = Clip & { kind: TrackKind };
const imageCache = new Map<string, HTMLImageElement>();
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function drawCartoonConductor(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, time: number, phase: number, color = '#5b45a8') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const wave = Math.sin(time * 5 + phase) * 0.58;
  const bob = Math.sin(time * 3.2 + phase) * 3;
  ctx.translate(0, bob);
  // Soft ground shadow
  ctx.fillStyle = 'rgba(24,36,35,.2)';
  ctx.beginPath(); ctx.ellipse(0, 7, 43, 10, 0, 0, Math.PI * 2); ctx.fill();
  // Legs and polished shoes
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#34334d'; ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(-13, -65); ctx.lineTo(-17 + Math.sin(time * 4 + phase) * 3, -12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(13, -65); ctx.lineTo(18 - Math.sin(time * 4 + phase) * 3, -12); ctx.stroke();
  ctx.fillStyle = '#25283d';
  ctx.beginPath(); ctx.ellipse(-22, -9, 18, 8, -.12, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(22, -9, 18, 8, .12, 0, Math.PI * 2); ctx.fill();
  // Body, jacket and lapels
  ctx.fillStyle = '#fff0d8';
  ctx.beginPath(); ctx.roundRect(-31, -153, 62, 96, 19); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(-34, -158, 68, 101, 20); ctx.fill();
  ctx.fillStyle = '#f4c95d';
  ctx.beginPath(); ctx.moveTo(-9,-151); ctx.lineTo(0,-112); ctx.lineTo(10,-151); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff2d2'; ctx.beginPath(); ctx.roundRect(-4,-145,8,63,4); ctx.fill();
  for (let i=0;i<3;i++) { ctx.fillStyle='#f4c95d'; ctx.beginPath(); ctx.arc(0,-132+i*18,2.5,0,Math.PI*2); ctx.fill(); }
  // Arms: one raised in a friendly wave
  ctx.strokeStyle = '#e8a47f'; ctx.lineWidth = 15;
  ctx.beginPath(); ctx.moveTo(-27,-140); ctx.quadraticCurveTo(-53,-112,-47,-79); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(27,-140); ctx.quadraticCurveTo(48,-128,52,-103); ctx.quadraticCurveTo(61,-89,65 + wave*12,-108 + wave*8); ctx.stroke();
  ctx.fillStyle = '#e8a47f'; ctx.beginPath(); ctx.arc(65 + wave*12,-108 + wave*8,10,0,Math.PI*2); ctx.fill();
  // Neck and friendly face
  ctx.fillStyle = '#e8a47f'; ctx.beginPath(); ctx.roundRect(-10,-177,20,26,8); ctx.fill();
  ctx.fillStyle = '#f2b58d'; ctx.beginPath(); ctx.ellipse(0,-198,35,39,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#684334'; ctx.beginPath(); ctx.arc(-2,-211,32,Math.PI,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-28,-195,8,12,0,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(28,-195,8,12,0,0,Math.PI*2); ctx.fill();
  // Eyes, brows and smile
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(-12,-199,7,9,0,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.ellipse(12,-199,7,9,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#2b3040'; ctx.beginPath(); ctx.arc(-11,-198,3.5,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(13,-198,3.5,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle = '#7d3d38'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0,-187,12,.15,Math.PI-.15); ctx.stroke();
  // Conductor cap and gold badge
  ctx.fillStyle = '#3e327e'; ctx.beginPath(); ctx.roundRect(-37,-240,74,22,8); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0,-239,31,13,0,Math.PI,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#f4c95d'; ctx.beginPath(); ctx.arc(0,-231,5,0,Math.PI*2); ctx.fill();
  ctx.restore();
}


function drawRigCharacter(ctx: CanvasRenderingContext2D, time: number, color: string, bones: Partial<Record<string, number>>, facial: FacialRigState) {
  const rad=(angle:number)=>angle*Math.PI/180;
  const segment=(x:number,y:number,length:number,angle:number,width:number,stroke:string)=>{
    ctx.save(); ctx.translate(x,y); ctx.rotate(rad(angle)); ctx.strokeStyle=stroke; ctx.lineWidth=width; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,length); ctx.stroke(); ctx.restore();
  };
  const torso=bones.torso??0, head=bones.head??facial.headTilt??0;
  const gait=Math.sin(time*7)*3;
  ctx.save(); ctx.translate(0,Math.sin(time*3.2)*2);
  // Rear legs and articulated lower legs.
  segment(-12,58,34,(bones.legL??-4)+gait,14,'#30384b');
  segment(-12+Math.sin(rad((bones.legL??-4)+gait))*20,91,28,bones.shinL??4,11,'#30384b');
  segment(12,58,34,(bones.legR??4)-gait,14,'#30384b');
  segment(12+Math.sin(rad((bones.legR??4)-gait))*20,91,28,bones.shinR??-4,11,'#30384b');
  // Torso and neck.
  ctx.save(); ctx.translate(0,torso*.25); ctx.fillStyle=color; ctx.beginPath(); ctx.roundRect(-29,-48,58,112,18); ctx.fill(); ctx.restore();
  ctx.fillStyle='#efb18c'; ctx.beginPath(); ctx.roundRect(-8,-65,16,24,6); ctx.fill();
  // Arms with shoulder and elbow articulation.
  segment(-26,-35,29,bones.armL??-18,13,'#efb18c');
  segment(-26+Math.sin(rad(bones.armL??-18))*29,-6,25,bones.forearmL??-8,11,'#efb18c');
  segment(26,-35,29,bones.armR??18,13,'#efb18c');
  segment(26+Math.sin(rad(bones.armR??18))*29,-6,25,bones.forearmR??8,11,'#efb18c');
  ctx.fillStyle='#efb18c'; ctx.beginPath(); ctx.arc(-26, -35, 7,0,Math.PI*2); ctx.arc(26,-35,7,0,Math.PI*2); ctx.fill();
  // Head, eyes, brows and mouth are driven by facial channels.
  ctx.save(); ctx.translate(0,-91); ctx.rotate(rad(head));
  ctx.fillStyle='#efb18c'; ctx.beginPath(); ctx.ellipse(0,0,35,39,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#4c3028'; ctx.beginPath(); ctx.arc(0,-13,34,Math.PI,Math.PI*2); ctx.fill();
  const eyeY=-2, eyeScale=Math.max(.08,1-clamp(facial.blink,0,1));
  ctx.fillStyle='#fff';
  for(const x of [-12,12]){ctx.save();ctx.translate(x,eyeY);ctx.scale(1,eyeScale);ctx.beginPath();ctx.ellipse(0,0,7,9,0,0,Math.PI*2);ctx.fill();ctx.restore();}
  ctx.fillStyle='#242b38';
  for(const x of [-11,13]){ctx.beginPath();ctx.arc(x+facial.eyeDirX*4,eyeY+facial.eyeDirY*4,3.4,0,Math.PI*2);ctx.fill();}
  ctx.strokeStyle='#4c3028';ctx.lineWidth=2.5;
  ctx.beginPath();ctx.moveTo(-20,-15-facial.browLeft*7);ctx.lineTo(-5,-14-facial.browLeft*7);ctx.stroke();
  ctx.beginPath();ctx.moveTo(5,-14-facial.browRight*7);ctx.lineTo(20,-15-facial.browRight*7);ctx.stroke();
  ctx.fillStyle='#762f3c';ctx.beginPath();ctx.ellipse(0,13,7+facial.mouthOpen*4,2+facial.mouthOpen*9,0,0,Math.PI*2);ctx.fill();
  ctx.restore();
  // Shoes and finishing details.
  ctx.fillStyle='#20283a';ctx.beginPath();ctx.ellipse(-19,124,18,7,-.1,0,Math.PI*2);ctx.ellipse(19,124,18,7,.1,0,Math.PI*2);ctx.fill();
  ctx.restore();
}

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

  // A small storybook train glides along the distant track. Its position is
  // time-based so scrubbing and playback always show the same frame.
  const trainProgress = (t % 9) / 9;
  const trainX = -width * 0.55 + trainProgress * width * 1.9;
  const trainY = height * 0.665;
  ctx.save();
  ctx.translate(trainX, trainY);
  ctx.fillStyle = '#493d38';
  ctx.fillRect(-width*.62, 22, width*1.24, 5);
  ctx.fillStyle = '#d8c7a2';
  for (let i=0;i<14;i++) {
    ctx.fillRect(-width*.62+i*width*.095, 18, width*.045, 13);
  }
  for (let i=0;i<3;i++) {
    const carX = -width*.24 + i*width*.17;
    ctx.fillStyle = ['#e7b95e','#6e9b85','#d77b55'][i];
    ctx.beginPath(); ctx.roundRect(carX, -height*.045, width*.15, height*.045, 7); ctx.fill();
    ctx.fillStyle = '#fff0c9';
    for (let j=0;j<2;j++) {
      ctx.beginPath(); ctx.roundRect(carX+width*(.025+j*.065), -height*.035, width*.04, height*.025, 3); ctx.fill();
    }
    ctx.fillStyle = '#35394a';
    for (let j=0;j<2;j++) { ctx.beginPath(); ctx.arc(carX+width*(.04+j*.08), 2, width*.012, 0, Math.PI*2); ctx.fill(); }
  }
  // Rounded locomotive with a friendly face on its front.
  ctx.fillStyle = '#c94f43'; ctx.beginPath(); ctx.roundRect(width*.22,-height*.065,width*.16,height*.065,10); ctx.fill();
  ctx.fillStyle = '#e9b75d'; ctx.fillRect(width*.235,-height*.082,width*.11,height*.02);
  ctx.fillStyle = '#f8dfaa'; ctx.beginPath(); ctx.roundRect(width*.315,-height*.052,width*.045,height*.035,5); ctx.fill();
  ctx.fillStyle = '#f5d36d'; ctx.beginPath(); ctx.arc(width*.38,-height*.028,width*.012,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#33384b';
  for (let j=0;j<3;j++) { ctx.beginPath(); ctx.arc(width*(.25+j*.07), 1, width*.014, 0, Math.PI*2); ctx.fill(); }
  // Soft steam puffs
  ctx.fillStyle = 'rgba(255,255,255,.72)';
  for (let i=0;i<3;i++) {
    const puff = (t*24+i*22)%62;
    ctx.beginPath(); ctx.arc(width*.255-puff*.15, -height*.09-puff*.35, width*(.012+puff*.00015), 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();

  const active: ActiveClip[] = project.tracks.flatMap(track => track.clips
    .filter(clip => t >= clip.start && t < clip.start + clip.duration)
    .map(clip => ({ ...clip, kind: track.kind })));
  const characters = active.filter(c => c.kind === 'character');
  const drawCharacter = (character?: ActiveClip) => {
    const assetUrl = character ? assets[character.id] : undefined;
    const bob = Math.sin(t*2.4 + (character?.start ?? 0))*height*.008;
    const transform = character ? sampleTransform(character.keyframes, t - character.start) : sampleTransform();
    ctx.save();
    ctx.translate(width*.5 + transform.x*width, height*.57 + transform.y*height + bob);
    ctx.rotate(transform.rotation * Math.PI / 180);
    ctx.scale(transform.scale, transform.scale);
    ctx.globalAlpha = transform.opacity;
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
        ctx.drawImage(img, -w/2, -h, w, h);
      } else {
        ctx.font = `${Math.round(width*.2)}px system-ui`; ctx.textAlign='center'; ctx.fillText('🐒', 0, 0);
      }
    } else {
      const palette = ['#5b45a8', '#287f80', '#bd6547', '#456b9a'];
      const paletteIndex = character ? Math.abs(character.id.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0)) % palette.length : 0;
      if (character?.boneKeyframes?.length || character?.facialKeyframes?.length) {
        const localTime=t-character.start;
        const bones=sampleBonePose(character.boneKeyframes ?? [],localTime);
        const base:FacialRigState={blink:0,eyeDirX:0,eyeDirY:0,browLeft:0,browRight:0,mouthOpen:.05,mouthSmile:.1,viseme:'rest',jawDrop:0,headTilt:0};
        const facial=sampleFacialState(character.facialKeyframes ?? [],localTime,base);
        ctx.save(); ctx.scale(Math.min(width,height)/360,Math.min(width,height)/360);
        drawRigCharacter(ctx,t,palette[paletteIndex],bones,facial); ctx.restore();
      } else {
        drawCartoonConductor(ctx, 0, 0, Math.min(width, height) / 540, t, paletteIndex * 1.7, palette[paletteIndex]);
      }
    }
    ctx.restore();
  };
  if (characters.length) characters.forEach(drawCharacter);
  else drawCharacter();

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
  const trackIds = new Set<string>();
  const clipIds = new Set<string>();
  return p.tracks.every((track: unknown) => {
    if (!track || typeof track !== 'object' || Array.isArray(track)) return false;
    const t = track as Record<string, unknown>;
    if (typeof t.id !== 'string' || trackIds.has(t.id) || typeof t.name !== 'string' || !['video','character','voice','music','sfx'].includes(String(t.kind)) || !Array.isArray(t.clips)) return false;
    trackIds.add(t.id);
    return t.clips.every((clip: unknown) => {
      if (!clip || typeof clip !== 'object' || Array.isArray(clip)) return false;
      const c = clip as Record<string, unknown>;
      if (typeof c.id !== 'string' || clipIds.has(c.id)) return false;
      clipIds.add(c.id);
      const baseValid = typeof c.id === 'string' && typeof c.name === 'string' && Number.isFinite(c.start) && (c.start as number) >= 0 && Number.isFinite(c.duration) && (c.duration as number) > 0 && (c.start as number) + (c.duration as number) <= (p.duration as number) + 0.0001 && typeof c.color === 'string';
      if (!baseValid) return false;
      if (c.keyframes === undefined) return true;
      if (!Array.isArray(c.keyframes)) return false;
      const keyframeIds = new Set<string>();
      return c.keyframes.every((frame: unknown) => {
        if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return false;
        const k = frame as Record<string, unknown>;
        if (typeof k.id !== 'string' || keyframeIds.has(k.id)) return false;
        keyframeIds.add(k.id);
        return Number.isFinite(k.time) && (k.time as number) >= 0 && (k.time as number) <= (c.duration as number) && Number.isFinite(k.x) && Number.isFinite(k.y) && Number.isFinite(k.scale) && (k.scale as number) > 0 && Number.isFinite(k.rotation) && Number.isFinite(k.opacity) && (k.opacity as number) >= 0 && (k.opacity as number) <= 1;
      });
    });
  });
}

export function clipAt(project: StudioProject, time: number): Clip | undefined {
  return project.tracks.flatMap(t => t.clips).find(c => time >= c.start && time < c.start + c.duration);
}
