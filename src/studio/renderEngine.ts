import type { StudioProject } from '../project';
import type { CharacterAsset, SceneSpec, StudioDocument } from './types';
import { sampleTransform } from '../animation';
import { sampleCamera } from './sceneEngine';
import { sampleBonePose, sampleFacialState } from './rigAnimation';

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
function drawHuman(ctx:CanvasRenderingContext2D,ch:CharacterAsset,x:number,y:number,s:number,t:number,face:CharacterAsset['rig']['facial'],bones:Partial<Record<import('./types').BoneId,number>>) {
  const costume=ch.costumes.find(c=>c.id===ch.activeCostumeId)??ch.costumes[0];
  const primary=costume?.primaryColor??'#e85d75',secondary=costume?.secondaryColor??'#28344b';
  const bob=Math.sin(t*5+(x*.01))*3*s; const torso=(bones.torso??0)*Math.PI/180; const headTilt=(face.headTilt+(bones.head??0))*Math.PI/180;
  ctx.save();ctx.translate(x,y+bob);ctx.scale(s,s);
  ctx.fillStyle='rgba(24,28,32,.22)';ctx.beginPath();ctx.ellipse(0,5,47,10,0,0,Math.PI*2);ctx.fill();
  // legs, shoes, and body
  ctx.strokeStyle=secondary;ctx.lineWidth=13;ctx.lineCap='round';
  ctx.save();ctx.translate(-13,-54);ctx.rotate((bones.legL??0)*Math.PI/180);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-3,46);ctx.stroke();ctx.restore();
  ctx.save();ctx.translate(13,-54);ctx.rotate((bones.legR??0)*Math.PI/180);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(4,46);ctx.stroke();ctx.restore();
  ctx.fillStyle='#252b39';ctx.beginPath();ctx.ellipse(-22,-5,19,7,-.1,0,Math.PI*2);ctx.ellipse(22,-5,19,7,.1,0,Math.PI*2);ctx.fill();
  ctx.save();ctx.rotate(torso);ctx.fillStyle=primary;roundRect(ctx,-34,-151,68,99,20);
  ctx.strokeStyle='#efb18c';ctx.lineWidth=13;ctx.save();ctx.translate(-29,-128);ctx.rotate((bones.armL??-8)*Math.PI/180);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-19,45);ctx.stroke();ctx.restore();ctx.save();ctx.translate(29,-128);ctx.rotate((bones.armR??8)*Math.PI/180);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(20,43);ctx.stroke();ctx.restore();
  ctx.fillStyle='#efb18c';roundRect(ctx,-9,-169,18,25,7);ctx.save();ctx.translate(0,-195);ctx.rotate(headTilt);ctx.beginPath();ctx.ellipse(0,0,38,42,0,0,Math.PI*2);ctx.fill();
  // Individual hair silhouette from the character's name and personality.
  ctx.fillStyle=secondary;ctx.beginPath();ctx.arc(0,-12,37,Math.PI,Math.PI*2);ctx.lineTo(34,2);ctx.quadraticCurveTo(17,-9,8,5);ctx.quadraticCurveTo(-5,-16,-18,5);ctx.quadraticCurveTo(-31,-6,-36,8);ctx.closePath();ctx.fill();
  const eyeY=face.blink>.75?0:0;ctx.fillStyle='#fff';ctx.beginPath();if(face.blink>.75){ctx.ellipse(-13,0,8,2,0,0,Math.PI*2);ctx.ellipse(13,0,8,2,0,0,Math.PI*2);}else{ctx.ellipse(-13,0,8,11,0,0,Math.PI*2);ctx.ellipse(13,0,8,11,0,0,Math.PI*2);}ctx.fill();
  ctx.fillStyle='#273143';ctx.beginPath();ctx.arc(-11+face.eyeDirX*5,face.eyeDirY*5+eyeY,3.8,0,Math.PI*2);ctx.arc(15+face.eyeDirX*5,face.eyeDirY*5+eyeY,3.8,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle=secondary;ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(-22,-16-face.browLeft*7);ctx.lineTo(-5,-17+face.browLeft*7);ctx.moveTo(5,-17-face.browRight*7);ctx.lineTo(22,-16+face.browRight*7);ctx.stroke();
  ctx.fillStyle='#713f39';if(face.mouthOpen>.12){ctx.beginPath();ctx.ellipse(0,20,7+face.mouthOpen*5,3+face.jawDrop*9,0,0,Math.PI*2);ctx.fill();}else{ctx.strokeStyle='#713f39';ctx.lineWidth=3;ctx.beginPath();ctx.arc(0,12,11,face.mouthSmile<0?Math.PI+.2:.15,face.mouthSmile<0?Math.PI*2-.2:Math.PI-.15);ctx.stroke();}
  ctx.restore();ctx.restore();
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
export function resolveSceneAtTime(project:StudioProject,doc:StudioDocument,time:number) {const t=clamp(time,0,project.duration);const activeVideo=project.tracks.find(track=>track.kind==='video')?.clips.filter(clip=>t>=clip.start&&t<clip.start+clip.duration).sort((a,b)=>b.start-a.start)[0];const scene=doc.scenes.find(item=>item.id===activeVideo?.id)??doc.scenes.find(item=>item.shots.some(shot=>t>=shot.start&&t<shot.start+shot.duration));const sceneStart=activeVideo?.start??0;const localTime=t-sceneStart;const activeShot=scene?.shots.filter(shot=>localTime>=shot.start&&localTime<shot.start+shot.duration).sort((a,b)=>b.start-a.start)[0];return {scene,sceneStart,localTime,activeShot};}
export function drawStudioFrame(ctx:CanvasRenderingContext2D,project:StudioProject,doc:StudioDocument,time:number,assets:Record<string,string>,onAssetReady?:()=>void) {
  const w=ctx.canvas.width,h=ctx.canvas.height,t=clamp(time,0,project.duration);
  const {scene,localTime,activeShot}=resolveSceneAtTime(project,doc,t);
  ctx.clearRect(0,0,w,h);drawBackground(ctx,scene,w,h,t);
  if(scene?.backgroundAssetId){const bg=resolveAssetUrl(doc,assets,scene.backgroundAssetId);if(bg)drawImageCover(ctx,bg,w,h,onAssetReady);}
  const camera=activeShot?sampleCamera(activeShot.cameraKeyframes,localTime-activeShot.start):undefined;
  ctx.save();
  if(camera){const zoom=clamp(camera.zoom,.5,3);const shake=clamp(camera.shake,0,30);const sx=shake?Math.sin(t*47)*shake:0,sy=shake?Math.cos(t*39)*shake:0;ctx.translate(w*.5+camera.x*w+sx,h*.5+camera.y*h+sy);ctx.rotate(camera.rotation*Math.PI/180);ctx.scale(zoom,zoom);ctx.translate(-w*.5,-h*.5);}
  if(scene){
    (scene.props ?? []).forEach(prop=>{const px=w*(.5+prop.x),py=h*(.55+prop.y),asset=resolveAssetUrl(doc,assets,prop.assetId);if(!asset||!drawImage(ctx,asset,px,py,Math.min(w,h)*.28,Math.min(w,h)*.28,onAssetReady))drawProp(ctx,prop.name,px,py,clamp(prop.scale,.2,4),prop.rotation);});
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
      const x=w*(chars.length===1?.5:(i===0?.34:.66))+tr.x*w;
      const y=h*.79+tr.y*h;
      const s=clamp(tr.scale,0.45,2.4)*Math.min(w,h)/560;
      const imageUrl=assets[ch.id]??ch.views.front??resolveAssetUrl(doc,assets,ch.id);
      const isBird=/crow|bird|raven|kittu/i.test(ch.name+' '+(ch.role??'')+' '+(ch.personality??''));
      // Keep generated artwork as the idle/standby visual, but never let a full-body
      // bitmap short-circuit the rig while a clip is driving bones or facial cues.
      const hasRigMotion=!!clip&&(clip.boneKeyframes?.length??0)>0;
      const hasFaceMotion=!!clip&&(clip.facialKeyframes?.length??0)>0;
      if(imageUrl&&!isBird&&!hasRigMotion&&!hasFaceMotion&&drawImage(ctx,imageUrl,x,y,s*250,s*420,onAssetReady))return;
      if(isBird)drawCrow(ctx,x,y,s,t);
      else drawHuman(ctx,ch,x,y,s,t,face,bones);
    });
    activeClips.filter(clip=>!usedClipIds.has(clip.id)&&assets[clip.id]).forEach((clip,index)=>{const tr=sampleTransform(clip.keyframes,t-clip.start);const x=w*(activeClips.length===1?.5:(index===0?.34:.66))+tr.x*w;const y=h*.79+tr.y*h;const scale=clamp(tr.scale,.45,2.4)*Math.min(w,h)/560;drawImage(ctx,assets[clip.id],x,y,scale*250,scale*420,onAssetReady);});
    (scene.vfx ?? []).forEach(layer=>{if(t<layer.start||t>=layer.start+layer.duration)return;ctx.save();ctx.globalAlpha=clamp(layer.intensity,0,1);if(layer.type==='glow'||layer.type==='magic'){const g=ctx.createRadialGradient(w*.5,h*.5,5,w*.5,h*.5,w*.5);g.addColorStop(0,layer.color??'rgba(255,220,130,.4)');g.addColorStop(1,'transparent');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}ctx.restore();});
  }
  if(activeShot?.title){ctx.fillStyle='rgba(10,15,20,.48)';roundRect(ctx,w*.06,h*.86,w*.88,h*.075,8);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font=`700 ${Math.round(w*.035)}px system-ui`;ctx.fillText(activeShot.title,w*.5,h*.91,w*.8);}
  ctx.restore();
  return {sceneId:scene?.id,shotId:activeShot?.id,characters:scene?.characterIds?.length??0};
}
