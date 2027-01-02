import type { StudioProject } from '../project';
import type { CharacterAsset, SceneSpec, StudioDocument } from './types';
import { sampleTransform } from '../animation';
import { sampleCamera } from './sceneEngine';
import { sampleBonePose, sampleFacialState, computeSecondaryLag } from './rigAnimation';

const imageCache = new Map<string, HTMLImageElement>();
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const palettes = {
  day: ['#8cc9e8', '#f8dfb0', '#76a85f', '#3d7045'],
  sunset: ['#704b87', '#f2a36b', '#9b765c', '#4e5144'],
  night: ['#101d38', '#33435b', '#344b4c', '#172d2b'],
  dawn: ['#789db5', '#f4b18a', '#7d9c75', '#466b57'],
};
function roundRect(ctx: CanvasRenderingContext2D, x:number,y:number,w:number,h:number,r:number) {
  ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fill();
}
export function getScenePalette(timeOfDay?: string) { return palettes[timeOfDay as keyof typeof palettes] ?? palettes.day; }
export function getRenderDimensions(settings?: Pick<StudioDocument['renderSettings'], 'resolution' | 'aspectRatio'>) {
  const heights = { '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };
  const height = heights[settings?.resolution ?? '1080p'];
  const ratio = settings?.aspectRatio ?? '9:16';
  if (ratio === '16:9') return { width: Math.round(height * 16 / 9), height };
  if (ratio === '1:1') return { width: height, height };
  return { width: height, height: Math.round(height * 16 / 9) };
}
export function getPreviewDimensions(settings?: Pick<StudioDocument['renderSettings'], 'aspectRatio'>) {
  const ratio = settings?.aspectRatio ?? '9:16';
  if (ratio === '16:9') return { width: 960, height: 540 };
  if (ratio === '1:1') return { width: 720, height: 720 };
  return { width: 540, height: 960 };
}

export function getPropRenderSize(scale: number, minDimension: number) {
  return minDimension * 0.28 * clamp(scale, 0.2, 4);
}

export function getSceneFrameAssetId(scene: SceneSpec | undefined, localTime: number): string | undefined {
  const sequence = scene?.frameSequence;
  if (!sequence?.length) return scene?.backgroundAssetId;
  const frame = sequence.filter(item => item.time <= localTime + 1e-7).at(-1) ?? sequence[0];
  return frame.assetId;
}

export function getCharacterBaseX(index: number, count: number) {
  if (count <= 1) return 0.5;
  if (count === 2) return index === 0 ? 0.34 : 0.66;
  return 0.2 + (index / (count - 1)) * 0.6;
}

export function getCharacterX(baseX: number, offset: number, width: number) {
  return clamp(width * (baseX + offset * 0.25), width * 0.15, width * 0.85);
}
function resolveAssetUrl(doc: StudioDocument, assets: Record<string, string>, assetId?: string): string | undefined {
  if (!assetId) return undefined;
  const item = doc.assets.find(asset => asset.id === assetId);
  return item?.url ?? item?.dataUrl ?? assets[assetId];
}
function drawBackground(ctx:CanvasRenderingContext2D, scene:SceneSpec|undefined, w:number,h:number,t:number) {
  const p = getScenePalette(scene?.timeOfDay);
  const g=ctx.createLinearGradient(0,0,0,h); g.addColorStop(0,p[0]); g.addColorStop(.62,p[1]); g.addColorStop(.621,p[2]); g.addColorStop(1,p[3]);
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  if (/interior|inside|room|kitchen|bedroom|office|classroom|hall/i.test(scene?.setting ?? '')) {
    ctx.fillStyle='#e7c99c';ctx.fillRect(0,h*.08,w,h*.72);
    ctx.fillStyle='#9a6546';ctx.fillRect(0,h*.78,w,h*.22);
    ctx.fillStyle='#704a38';ctx.fillRect(w*.08,h*.17,w*.84,h*.025);
    for(let i=0;i<3;i++){ctx.fillStyle=['#e5a95d','#7caa8c','#d77d6b'][i];roundRect(ctx,w*(.12+i*.27),h*.25,w*.18,h*.27,8);}
  } else {
    ctx.fillStyle=p[2];ctx.beginPath();ctx.ellipse(w*.25,h*.72,w*.65,h*.17,-.04,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=p[3];ctx.beginPath();ctx.ellipse(w*.85,h*.76,w*.62,h*.2,.04,0,Math.PI*2);ctx.fill();
    const sunColor=scene?.timeOfDay==='night'?'#e6e9ef':'#ffe5a1';
    ctx.fillStyle=sunColor;ctx.beginPath();ctx.arc(w*.78,h*.17,w*.055,0,Math.PI*2);ctx.fill();
    // A location-aware silhouette rather than a permanently hard-coded train.
    if (/street|village|town|school|house|home/i.test(scene?.location ?? '')) {
      ctx.fillStyle='#e7d4b4';ctx.fillRect(w*.08,h*.43,w*.24,h*.27);
      ctx.fillStyle='#a95c4d';ctx.beginPath();ctx.moveTo(w*.04,h*.44);ctx.lineTo(w*.2,h*.29);ctx.lineTo(w*.36,h*.44);ctx.closePath();ctx.fill();
      ctx.fillStyle='#526b80';ctx.fillRect(w*.15,h*.52,w*.07,h*.1);
    }
    if (/forest|wood|jungle|garden|park|courtyard|mango|tree/i.test((scene?.location??'')+' '+(scene?.title??''))) {
      for(let i=0;i<7;i++){const x=w*(.04+i*.15),y=h*(.44+(i%3)*.035);ctx.fillStyle='#684b37';ctx.fillRect(x+w*.025,y,w*.025,h*.24);ctx.fillStyle=['#347b4e','#4e9156','#286b48'][i%3];ctx.beginPath();ctx.arc(x+w*.037,y-h*.015,w*.09,0,Math.PI*2);ctx.fill();}
    }
  }
  // Atmospheric details stay deterministic while scrubbing.
  if(scene?.weather==='rain') {
    ctx.strokeStyle='rgba(220,239,255,.58)';ctx.lineWidth=2;
    for(let i=0;i<55;i++){const x=(i*83+t*145)%w,y=(i*47+t*290)%h;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-5,y+17);ctx.stroke();}
  } else if(scene?.weather==='snow') {
    ctx.fillStyle='rgba(255,255,255,.85)';for(let i=0;i<42;i++){ctx.beginPath();ctx.arc((i*71+Math.sin(t+i)*16)%w,(i*59+t*38)%h,2,0,Math.PI*2);ctx.fill();}
  }
}
function drawVisemeMouth(ctx: CanvasRenderingContext2D, face: CharacterAsset['rig']['facial']) {
  const ink = '#1d1822';
  const v = face.viseme;
  const open = clamp(face.mouthOpen, 0, 1);
  const smile = clamp(face.mouthSmile, -1, 1);
  ctx.save();
  ctx.translate(0, 21);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (open <= 0.1 && (v === 'rest' || v === 'M')) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-10, smile > 0 ? -1 : 1);
    ctx.quadraticCurveTo(0, 2 + smile * 7, 10, smile > 0 ? -1 : 1);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const rx = v === 'O' || v === 'U' ? 6.5 : v === 'I' || v === 'E' ? 11.5 : 8.5 + open * 3;
  const ry = v === 'O' ? 7.5 + open * 3 : v === 'U' ? 5.5 + open * 2 : v === 'F' ? 4 : 3.5 + Math.max(open, face.jawDrop) * 7.5;
  ctx.fillStyle = '#5c1f29';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  // Teeth band for open expressions
  if (ry > 4.5 && v !== 'O' && v !== 'U') {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#fff9f0';
    ctx.fillRect(-rx, -ry, rx * 2, Math.min(4.2, ry * 0.65));
    // Tongue hint
    ctx.fillStyle = '#e06d78';
    ctx.beginPath();
    ctx.ellipse(0, ry * 0.72, rx * 0.68, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.stroke();
  ctx.restore();
}

function drawHuman(
  ctx: CanvasRenderingContext2D,
  ch: CharacterAsset,
  x: number,
  y: number,
  s: number,
  t: number,
  face: CharacterAsset['rig']['facial'],
  bones: Partial<Record<import('./types').BoneId, number>>,
  squash: { scaleX?: number; scaleY?: number; velocityX?: number } = {},
) {
  const ink = '#1d1822';
  const costume = ch.costumes.find(c => c.id === ch.activeCostumeId) ?? ch.costumes[0];
  const primary = costume?.primaryColor ?? '#e85d75';
  const secondary = costume?.secondaryColor ?? '#28344b';
  const accent = costume?.accentColor ?? '#f2b84b';
  const identitySeed = [ch.id, ch.name, ch.personality ?? ''].join('|').split('').reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 2166136261);
  const skin = ['#f4c9a2', '#e0a47c', '#c68863', '#ecc098', '#966349', '#d29671'][identitySeed % 6];
  const darkSkin = ['#c68a65', '#b07253', '#8a5640', '#c08260'][identitySeed % 4];
  const hairColor = ['#24202a', '#4d3326', '#1b2030', '#70472e', '#b07d3e'][Math.floor(identitySeed / 7) % 5];
  const eyeColor = ['#223859', '#3d6e57', '#5c4033', '#2e4e7a'][Math.floor(identitySeed / 13) % 4];
  const faceWidth = 32 + (identitySeed % 6);
  const angle = (id: import('./types').BoneId, base = 0) => (bones[id] ?? base) * Math.PI / 180;
  const bob = Math.sin(t * 5 + x * 0.01) * 2.2;
  const sx = clamp(squash.scaleX ?? 1, 0.5, 1.8);
  const sy = clamp(squash.scaleY ?? 1, 0.5, 1.8);
  const sway = computeSecondaryLag(t, squash.velocityX ?? 0, 1.05, 0.35);

  const limb = (ax: number, ay: number, upper: number, lower: number, upperLen: number, lowerLen: number, width: number, color: string, handAngle = 0) => {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(upper);
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = width + 4.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, upperLen); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, upperLen); ctx.stroke();
    ctx.translate(0, upperLen);
    ctx.rotate(lower);
    ctx.strokeStyle = ink;
    ctx.lineWidth = width * 0.8 + 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, lowerLen); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width * 0.8;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, lowerLen); ctx.stroke();
    ctx.translate(0, lowerLen);
    ctx.rotate(handAngle);
    ctx.fillStyle = skin;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(0, 5, width * 0.36, width * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  };

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s * sx, s * sy);
  // Grounded contact shadow
  ctx.fillStyle = 'rgba(20,24,32,.24)';
  ctx.beginPath(); ctx.ellipse(0, 5, 48, 10, 0, 0, Math.PI * 2); ctx.fill();

  // Articulated legs with crisp ink outlines
  const leg = (side: -1 | 1, hip: import('./types').BoneId, knee: import('./types').BoneId, foot: import('./types').BoneId) => {
    ctx.save();
    ctx.translate(side * 15, -62);
    ctx.rotate(angle(hip));
    ctx.fillStyle = secondary; ctx.strokeStyle = ink; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.roundRect(-10, 0, 20, 43, 8); ctx.fill(); ctx.stroke();
    ctx.translate(0, 41);
    ctx.rotate(angle(knee));
    ctx.fillStyle = primary;
    ctx.beginPath(); ctx.roundRect(-9, 0, 18, 37, 7); ctx.fill(); ctx.stroke();
    ctx.translate(0, 35);
    ctx.rotate(angle(foot));
    ctx.fillStyle = '#242938';
    ctx.beginPath(); ctx.ellipse(side * 8, 8, 20, 7.5, side * 0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  };
  leg(-1, 'legL', 'shinL', 'footL');
  leg(1, 'legR', 'shinR', 'footR');

  // Torso, layered tunic, and secondary trailing scarf
  ctx.save();
  ctx.translate(0, -64);
  ctx.rotate(angle('hips'));
  ctx.fillStyle = secondary; ctx.strokeStyle = ink; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.roundRect(-34, -12, 68, 35, 12); ctx.fill(); ctx.stroke();
  ctx.translate(0, -20);
  ctx.rotate(angle('torso'));

  // Secondary trailing scarf tail behind shoulders
  ctx.save();
  ctx.translate(-8, -76);
  ctx.rotate((sway * 0.9) * Math.PI / 180);
  ctx.fillStyle = accent; ctx.strokeStyle = ink; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-24, 18, -36, 42);
  ctx.lineTo(-22, 46);
  ctx.quadraticCurveTo(-12, 22, 10, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Tunic body with cel-shaded gradient and bold outline
  const cloth = ctx.createLinearGradient(-35, -90, 35, 12);
  cloth.addColorStop(0, primary);
  cloth.addColorStop(1, secondary);
  ctx.fillStyle = cloth; ctx.strokeStyle = ink; ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(-30, -85);
  ctx.quadraticCurveTo(-42, -80, -40, -55);
  ctx.lineTo(-34, 12);
  ctx.quadraticCurveTo(0, 25, 34, 12);
  ctx.lineTo(40, -55);
  ctx.quadraticCurveTo(42, -80, 30, -85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Scarf collar & accent trim
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(-28, -86, 56, 15, 7); ctx.fill(); ctx.stroke();

  // Articulated sleeves, forearms, and hands
  limb(-30, -72, angle('armL', -8), angle('forearmL', 12), 31, 30, 14, primary, angle('handL'));
  limb(30, -72, angle('armR', 8), angle('forearmR', -12), 31, 30, 14, primary, angle('handR'));
  ctx.restore();

  // Neck
  ctx.fillStyle = skin; ctx.strokeStyle = ink; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.roundRect(-9, -91, 18, 24, 6); ctx.fill(); ctx.stroke();

  // Head & expressive face
  ctx.save();
  ctx.translate(0, -111);
  ctx.rotate(angle('neck') + angle('head') + face.headTilt * Math.PI / 180);

  // Ears
  ctx.fillStyle = darkSkin; ctx.strokeStyle = ink; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(-faceWidth - 2, 2, 6, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(faceWidth + 2, 2, 6, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Head shape with warm cel gradient
  const headGrad = ctx.createRadialGradient(-12, -17, 3, 0, 0, 44);
  headGrad.addColorStop(0, '#ffe0c0');
  headGrad.addColorStop(0.75, skin);
  headGrad.addColorStop(1, darkSkin);
  ctx.fillStyle = headGrad; ctx.strokeStyle = ink; ctx.lineWidth = 2.8;
  ctx.beginPath(); ctx.ellipse(0, 0, faceWidth, 41, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Stylized hair with subtle secondary tuft sway
  ctx.save();
  ctx.rotate((sway * 0.14) * Math.PI / 180);
  ctx.fillStyle = hairColor; ctx.strokeStyle = ink; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-faceWidth - 2, -6);
  ctx.quadraticCurveTo(-faceWidth - 10, -50, -4, -50);
  ctx.quadraticCurveTo(faceWidth - 4, -54, faceWidth + 5, -15);
  ctx.lineTo(faceWidth - 5, -4);
  ctx.quadraticCurveTo(13, -24, 2, -16);
  ctx.quadraticCurveTo(-14, -27, -faceWidth + 8, -6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Expressive eyes with smooth blinking eyelids and catchlights
  const blink = clamp(face.blink, 0, 1);
  const eyeRy = Math.max(1.2, 9.5 * (1 - blink));
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = ink; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.ellipse(-14, -5, 7.5, eyeRy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(14, -5, 7.5, eyeRy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (blink < 0.72) {
    const pxL = -13.5 + clamp(face.eyeDirX, -1, 1) * 3.8;
    const pxR = 14.5 + clamp(face.eyeDirX, -1, 1) * 3.8;
    const py = -5 + clamp(face.eyeDirY, -1, 1) * 3.2;
    ctx.fillStyle = eyeColor;
    ctx.beginPath(); ctx.arc(pxL, py, 3.8, 0, Math.PI * 2); ctx.arc(pxR, py, 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.arc(pxL, py, 1.9, 0, Math.PI * 2); ctx.arc(pxR, py, 1.9, 0, Math.PI * 2); ctx.fill();
    // Catchlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(pxL - 1.3, py - 1.4, 1.3, 0, Math.PI * 2); ctx.arc(pxR - 1.3, py - 1.4, 1.3, 0, Math.PI * 2); ctx.fill();
  }

  // Animated eyebrows
  ctx.strokeStyle = hairColor; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-22, -19 - face.browLeft * 5);
  ctx.quadraticCurveTo(-14, -22 - face.browLeft * 6, -6, -18 + face.browLeft * 2.5);
  ctx.moveTo(6, -18 + face.browRight * 2.5);
  ctx.quadraticCurveTo(14, -22 - face.browRight * 6, 22, -19 - face.browRight * 5);
  ctx.stroke();

  // Nose
  ctx.strokeStyle = darkSkin; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(-2.5, 9); ctx.lineTo(3, 10.5); ctx.stroke();

  // Viseme-synced mouth
  drawVisemeMouth(ctx, face);

  ctx.restore();
  ctx.restore();
}
function drawCrow(ctx:CanvasRenderingContext2D,x:number,y:number,s:number,t:number) {
  ctx.save();ctx.translate(x,y+Math.sin(t*6)*3);ctx.scale(s,s);
  ctx.fillStyle='rgba(20,20,25,.2)';ctx.beginPath();ctx.ellipse(0,5,48,10,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#242832';ctx.beginPath();ctx.ellipse(0,-72,42,54,-.12,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#303642';ctx.beginPath();ctx.ellipse(0,-139,38,39,0,0,Math.PI*2);ctx.fill();
  // glossy feather crown and cheek tufts
  ctx.fillStyle='#171b24';ctx.beginPath();ctx.moveTo(-28,-161);ctx.lineTo(-22,-190);ctx.lineTo(-8,-169);ctx.lineTo(4,-194);ctx.lineTo(13,-166);ctx.lineTo(30,-184);ctx.lineTo(26,-151);ctx.closePath();ctx.fill();
  ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(-13,-141,9,0,Math.PI*2);ctx.arc(14,-141,9,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#e8bd48';ctx.beginPath();ctx.arc(-11,-140,4,0,Math.PI*2);ctx.arc(16,-140,4,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#e7a63e';ctx.beginPath();ctx.moveTo(-3,-130);ctx.lineTo(34,-122);ctx.lineTo(-2,-115);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#d69b35';ctx.lineWidth=7;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-12,-24);ctx.lineTo(-17,-5);ctx.moveTo(12,-24);ctx.lineTo(17,-5);ctx.stroke();
  ctx.fillStyle='#d69b35';ctx.beginPath();ctx.moveTo(-24,-5);ctx.lineTo(-4,-5);ctx.lineTo(-16,2);ctx.closePath();ctx.fill();ctx.beginPath();ctx.moveTo(7,-5);ctx.lineTo(27,-5);ctx.lineTo(16,2);ctx.closePath();ctx.fill();
  ctx.fillStyle='#171b24';ctx.beginPath();ctx.moveTo(-30,-85);ctx.lineTo(-78,-115);ctx.lineTo(-42,-67);ctx.closePath();ctx.fill();
  ctx.restore();
}
function drawProp(ctx:CanvasRenderingContext2D,name:string,x:number,y:number,scale:number,rotation:number) {
  ctx.save();ctx.translate(x,y);ctx.rotate(rotation*Math.PI/180);ctx.scale(scale,scale);
  const n=name.toLowerCase();
  if(/mango|fruit/.test(n)){ctx.fillStyle='#f5a623';ctx.beginPath();ctx.ellipse(0,0,19,27,-.5,0,Math.PI*2);ctx.fill();ctx.fillStyle='#4b8d45';ctx.beginPath();ctx.ellipse(8,-25,10,4,-.5,0,Math.PI*2);ctx.fill();}
  else if(/tree|plant|sapling/.test(n)){ctx.fillStyle='#805536';ctx.fillRect(-5,-30,10,35);ctx.fillStyle='#43894e';ctx.beginPath();ctx.arc(0,-40,23,0,Math.PI*2);ctx.fill();}
  else if(/bucket/.test(n)){ctx.fillStyle='#4b86a8';ctx.beginPath();ctx.moveTo(-17,-22);ctx.lineTo(17,-22);ctx.lineTo(13,12);ctx.lineTo(-13,12);ctx.closePath();ctx.fill();}
  else if(/pot/.test(n)){ctx.fillStyle='#b96d4e';ctx.beginPath();ctx.moveTo(-18,-12);ctx.lineTo(18,-12);ctx.lineTo(12,15);ctx.lineTo(-12,15);ctx.closePath();ctx.fill();}
  else {ctx.fillStyle='#d9b46a';roundRect(ctx,-17,-13,34,26,5);}
  ctx.restore();
}
function drawImageCover(ctx:CanvasRenderingContext2D,url:string,w:number,h:number,onReady?:()=>void) {let img=imageCache.get(url);if(!img){img=new Image();imageCache.set(url,img);img.onload=()=>onReady?.();img.onerror=()=>imageCache.delete(url);img.src=url;}if(img.complete&&img.naturalWidth){const k=Math.max(w/img.naturalWidth,h/img.naturalHeight);const dw=img.naturalWidth*k,dh=img.naturalHeight*k;ctx.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);return true;}return false;}
function drawImage(ctx:CanvasRenderingContext2D,url:string,x:number,y:number,maxW:number,maxH:number,onReady?:()=>void) {
  let img=imageCache.get(url);if(!img){img=new Image();imageCache.set(url,img);img.onload=()=>onReady?.();img.onerror=()=>imageCache.delete(url);img.src=url;}
  if(img.complete&&img.naturalWidth){const k=Math.min(maxW/img.naturalWidth,maxH/img.naturalHeight);ctx.drawImage(img,x-img.naturalWidth*k/2,y-img.naturalHeight*k,img.naturalWidth*k,img.naturalHeight*k);return true;}return false;
}
function drawImageCentered(ctx:CanvasRenderingContext2D,url:string,x:number,y:number,maxW:number,maxH:number,onReady?:()=>void) {
  let img=imageCache.get(url);if(!img){img=new Image();imageCache.set(url,img);img.onload=()=>onReady?.();img.onerror=()=>imageCache.delete(url);img.src=url;}
  if(img.complete&&img.naturalWidth){const k=Math.min(maxW/img.naturalWidth,maxH/img.naturalHeight);ctx.drawImage(img,x-img.naturalWidth*k/2,y-img.naturalHeight*k/2,img.naturalWidth*k,img.naturalHeight*k);return true;}return false;
}
export function resolveSceneAtTime(project:StudioProject,doc:StudioDocument,time:number) {const t=clamp(time,0,project.duration);const activeVideo=project.tracks.find(track=>track.kind==='video')?.clips.filter(clip=>t>=clip.start&&t<clip.start+clip.duration).sort((a,b)=>b.start-a.start)[0];const scene=doc.scenes.find(item=>item.id===activeVideo?.id)??doc.scenes.find(item=>item.shots.some(shot=>t>=shot.start&&t<shot.start+shot.duration));const sceneStart=activeVideo?.start??0;const localTime=t-sceneStart;const activeShot=scene?.shots.filter(shot=>localTime>=shot.start&&localTime<shot.start+shot.duration).sort((a,b)=>b.start-a.start)[0];return {scene,sceneStart,localTime,activeShot};}
function drawCelLayer(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, scale: number, pivot: { x: number; y: number }, rotation: number, onReady?: () => void) {
  let img = imageCache.get(url);
  if (!img) { img = new Image(); imageCache.set(url, img); img.onload = () => onReady?.(); img.onerror = () => imageCache.delete(url); img.src = url; }
  if (!img.complete || !img.naturalWidth) return false;
  const unit = scale / 1024;
  ctx.save();
  ctx.translate(x + (pivot.x - 512) * unit, y + (pivot.y - 1024) * unit);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(img, -pivot.x * unit, -pivot.y * unit, 1024 * unit, 1024 * unit);
  ctx.restore();
  return true;
}

/** Draw the generated transparent cel artwork in a stable back-to-front order.
 * The current five-piece native rig rotates each cel around an authored joint;
 * missing or still-loading layers return false so the renderer can use its safe fallback.
 */
function drawCharacterCels(ctx: CanvasRenderingContext2D, doc: StudioDocument, ch: CharacterAsset, x: number, y: number, scale: number, bones: Partial<Record<import('./types').BoneId, number>>, onReady?: () => void) {
  const get = (id: string) => resolveAssetUrl(doc, {}, `cel-${ch.id}-${id}`);
  const layers = { legs: get('legs'), torso: get('torso'), arms: get('arms'), neck: get('neck'), head: get('head') };
  if (!Object.values(layers).every(Boolean)) return false;
  // Warm the image cache first; never draw a partial stack over the procedural fallback.
  let ready = true;
  for (const url of Object.values(layers)) {
    if (!url) { ready = false; continue; }
    let img = imageCache.get(url);
    if (!img) { img = new Image(); imageCache.set(url, img); img.onload = () => onReady?.(); img.onerror = () => imageCache.delete(url); img.src = url; }
    if (!img.complete || !img.naturalWidth) ready = false;
  }
  if (!ready) return false;
  const angle = (id: import('./types').BoneId) => bones[id] ?? 0;
  // Full-canvas transparent cels share the same 1024×1024 coordinate system.
  // Scale maps that canvas to the same 250px character width as the static artwork.
  const k = scale * 250;
  const draw = (url: string | undefined, pivot: { x: number; y: number }, rotation: number) =>
    !!url && drawCelLayer(ctx, url, x, y, k, pivot, rotation, onReady);
  return draw(layers.legs, { x: 512, y: 900 }, (angle('legL') + angle('legR')) / 2)
    && draw(layers.torso, { x: 512, y: 610 }, angle('hips') + angle('torso'))
    && draw(layers.arms, { x: 512, y: 670 }, (angle('armL') + angle('armR') + angle('forearmL') + angle('forearmR')) / 4)
    && draw(layers.neck, { x: 512, y: 560 }, angle('neck'))
    && draw(layers.head, { x: 512, y: 380 }, angle('head'));
}
export function drawStudioFrame(ctx:CanvasRenderingContext2D,project:StudioProject,doc:StudioDocument,time:number,assets:Record<string,string>,onAssetReady?:()=>void) {
  const w=ctx.canvas.width,h=ctx.canvas.height,t=clamp(time,0,project.duration);
  const {scene,localTime,activeShot}=resolveSceneAtTime(project,doc,t);
  ctx.clearRect(0,0,w,h);drawBackground(ctx,scene,w,h,t);
  const frameAssetId = getSceneFrameAssetId(scene, localTime);
  if(frameAssetId){const bg=resolveAssetUrl(doc,assets,frameAssetId);if(bg)drawImageCover(ctx,bg,w,h,onAssetReady);}
  const camera=activeShot?sampleCamera(activeShot.cameraKeyframes,localTime-activeShot.start):undefined;
  ctx.save();
  if(camera){const zoom=clamp(camera.zoom,.5,3);const shake=clamp(camera.shake,0,30);const sx=shake?Math.sin(t*47)*shake:0,sy=shake?Math.cos(t*39)*shake:0;ctx.translate(w*.5+camera.x*w+sx,h*.5+camera.y*h+sy);ctx.rotate(camera.rotation*Math.PI/180);ctx.scale(zoom,zoom);ctx.translate(-w*.5,-h*.5);}
  if(scene){
    (scene.props ?? []).forEach(prop=>{const px=w*(.5+prop.x),py=h*(.55+prop.y),asset=resolveAssetUrl(doc,assets,prop.assetId),size=getPropRenderSize(prop.scale,Math.min(w,h));if(!asset||!drawImageCentered(ctx,asset,px,py,size,size,onAssetReady))drawProp(ctx,prop.name,px,py,clamp(prop.scale,.2,4),prop.rotation);});
    const activeClips=project.tracks.filter(tr=>tr.kind==='character').flatMap(tr=>tr.clips.filter(c=>t>=c.start&&t<c.start+c.duration));
    const sceneChars=(scene.characterIds ?? []).map(id=>doc.characters.find(c=>c.id===id)).filter((c):c is CharacterAsset=>!!c);
    const visible=sceneChars.filter(ch=>activeClips.length===0||activeClips.some(c=>c.name.toLowerCase().includes(ch.name.toLowerCase())||ch.name.toLowerCase().includes(c.name.toLowerCase())));
    const chars=visible.length?visible:sceneChars;
    const usedClipIds=new Set<string>();
    chars.forEach((ch,i)=>{
      const clip=[...activeClips].sort((a,b)=>b.start-a.start).find(c=>c.name.toLowerCase().includes(ch.name.toLowerCase())||ch.name.toLowerCase().includes(c.name.toLowerCase()));
      if(clip)usedClipIds.add(clip.id);
      const localClipTime=clip?clamp(t-clip.start,0,clip.duration):0;const tr=clip?sampleTransform(clip.keyframes,localClipTime):sampleTransform();
      const baseFace={...ch.rig.facial};const face=clip?sampleFacialState(clip.facialKeyframes??[],localClipTime,baseFace):baseFace;const bones=clip?sampleBonePose(clip.boneKeyframes??[],localClipTime):{};
      const baseX=getCharacterBaseX(i,chars.length);
      const x=getCharacterX(baseX,tr.x,w);
      const y=h*.70+tr.y*h;
      const s=clamp(tr.scale,0.45,2.4)*Math.min(w,h)/560;
      const imageUrl=assets[ch.id]??ch.views.front??resolveAssetUrl(doc,assets,ch.id);
      const isBird=/crow|bird|raven|kittu/i.test(ch.name+' '+(ch.role??'')+' '+(ch.personality??''));
      // Keep generated artwork as the idle/standby visual, but never let a full-body
      // bitmap short-circuit the rig while a clip is driving bones or facial cues.
      const hasRigMotion=!!clip&&(clip.boneKeyframes?.length??0)>0;
      const hasFaceMotion=!!clip&&(clip.facialKeyframes?.length??0)>0;
      if(imageUrl&&!isBird&&!hasRigMotion&&!hasFaceMotion&&drawImage(ctx,imageUrl,x,y,s*250,s*420,onAssetReady))return;
      // Prefer character-specific transparent cel artwork during bone animation so
      // motion does not replace the generated costume, palette and face with a generic rig.
      const hasCelRig = !isBird && (hasRigMotion || hasFaceMotion)
        && drawCharacterCels(ctx, doc, ch, x, y, s, bones, onAssetReady);
      if (hasCelRig) return;
      if(isBird)drawCrow(ctx,x,y,s,t);
      else {
        const prevTr = clip ? sampleTransform(clip.keyframes, Math.max(0, localClipTime - 0.05)) : tr;
        const velocityX = (tr.x - prevTr.x) / 0.05;
        drawHuman(ctx, ch, x, y, s, t, face, bones, { scaleX: tr.scaleX, scaleY: tr.scaleY, velocityX });
      }
    });
    activeClips.filter(clip=>!usedClipIds.has(clip.id)&&assets[clip.id]).forEach((clip,index)=>{const tr=sampleTransform(clip.keyframes,t-clip.start);const x=w*(activeClips.length===1?.5:(index===0?.34:.66))+tr.x*w;const y=h*.70+tr.y*h;const scale=clamp(tr.scale,.45,2.4)*Math.min(w,h)/560;drawImage(ctx,assets[clip.id],x,y,scale*250,scale*420,onAssetReady);});
    (scene.vfx ?? []).forEach(layer=>{if(t<layer.start||t>=layer.start+layer.duration)return;ctx.save();ctx.globalAlpha=clamp(layer.intensity,0,1);if(layer.type==='glow'||layer.type==='magic'){const g=ctx.createRadialGradient(w*.5,h*.5,5,w*.5,h*.5,w*.5);g.addColorStop(0,layer.color??'rgba(255,220,130,.4)');g.addColorStop(1,'transparent');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}ctx.restore();});
  }
  ctx.restore();
  return {sceneId:scene?.id,shotId:activeShot?.id,characters:scene?.characterIds?.length??0};
}
