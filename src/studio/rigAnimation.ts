import type { BoneId, FacialRigState } from './types';

export type Easing = 'linear' | 'ease-in' | 'ease-in-out' | 'ease-out' | 'hold' | 'anticipate' | 'overshoot';
export type BoneKeyframe = {
  id: string;
  time: number;
  angles: Partial<Record<BoneId, number>>;
  easing?: Easing;
};
export type FacialKeyframe = {
  id: string;
  time: number;
  state: Partial<FacialRigState>;
  easing?: Easing;
};
export type RigMotionPreset = 'idle' | 'walk' | 'run' | 'jump' | 'talk' | 'listen' | 'laugh' | 'cry' | 'dance' | 'wave' | 'point' | 'surprised';

const clamp = (v:number,min:number,max:number) => Math.min(max,Math.max(min,v));
const smooth = (v:number,e:Easing='ease-in-out') => {
  const t=clamp(v,0,1);
  if(e==='linear') return t;
  if(e==='hold') return t>=1 ? 1 : 0;
  if(e==='ease-in') return t*t*t;
  if(e==='ease-out') return 1-Math.pow(1-t,3);
  if(e==='anticipate') return t*t*(2.7*t-1.7);
  if(e==='overshoot') {
    const c1=1.70158, c3=c1+1;
    return 1+c3*Math.pow(t-1,3)+c1*Math.pow(t-1,2);
  }
  return t*t*(3-2*t);
};
const wrapAngle = (v:number) => ((v + 180) % 360 + 360) % 360 - 180;
const uid = (prefix:string,i:number) => prefix+'-'+i;

function bracket<T extends {time:number}>(frames:T[],time:number):[T,T,number] | null {
  if (!frames.length) return null;
  const sorted=[...frames].sort((a,b)=>a.time-b.time);
  if (time<=sorted[0].time) return [sorted[0],sorted[0],0];
  const last=sorted[sorted.length-1];
  if (time>=last.time) return [last,last,0];
  const i=sorted.findIndex(f=>f.time>=time);
  const a=sorted[i-1],b=sorted[i];
  return [a,b,(time-a.time)/Math.max(0.000001,b.time-a.time)];
}

export function sampleBonePose(frames:BoneKeyframe[],time:number):Partial<Record<BoneId,number>> {
  const pair=bracket(frames,time); if(!pair) return {};
  const [a,b,p0]=pair; const p=smooth(p0,b.easing);
  const ids=new Set([...Object.keys(a.angles),...Object.keys(b.angles)] as BoneId[]);
  const out:Partial<Record<BoneId,number>>={};
  for(const id of ids){
    const av=a.angles[id]??b.angles[id]??0, bv=b.angles[id]??av;
    out[id]=av+wrapAngle(bv-av)*p;
  }
  return out;
}

export function sampleFacialState(frames:FacialKeyframe[],time:number,base:FacialRigState):FacialRigState {
  const pair=bracket(frames,time); if(!pair) return {...base};
  const [a,b,p0]=pair; const p=smooth(p0,b.easing);
  const keys=['blink','eyeDirX','eyeDirY','browLeft','browRight','mouthOpen','mouthSmile','jawDrop','headTilt'] as const;
  const out={...base,...a.state} as FacialRigState;
  for(const key of keys){
    const av=typeof a.state[key]==='number'?a.state[key]!:base[key];
    const bv=typeof b.state[key]==='number'?b.state[key]!:av;
    out[key]=av+(bv-av)*p;
  }
  out.viseme=(p0<1 ? a.state.viseme : b.state.viseme) ?? base.viseme;
  return out;
}

export function solveTwoBoneIK(root:{x:number;y:number},target:{x:number;y:number},upper:number,lower:number):{upperAngle:number;lowerAngle:number;reachable:{x:number;y:number}} {
  const dx=target.x-root.x,dy=target.y-root.y;
  const raw=Math.hypot(dx,dy),distance=clamp(raw,Math.abs(upper-lower)+0.001,upper+lower-0.001);
  const base=Math.atan2(dy,dx);
  const elbow=Math.acos(clamp((upper*upper+lower*lower-distance*distance)/(2*upper*lower),-1,1));
  const shoulder=Math.acos(clamp((upper*upper+distance*distance-lower*lower)/(2*upper*distance),-1,1));
  return {upperAngle:(base-shoulder)*180/Math.PI,lowerAngle:(Math.PI-elbow)*180/Math.PI,reachable:{x:root.x+Math.cos(base)*distance,y:root.y+Math.sin(base)*distance}};
}

const curves:Record<RigMotionPreset,Array<{p:number;a:Partial<Record<BoneId,number>>;f?:Partial<FacialRigState>}>>={
 idle:[{p:0,a:{torso:0,head:0,armL:-8,armR:8,legL:0,legR:0},f:{blink:0,mouthSmile:.08}},{p:.5,a:{torso:1,head:-2,armL:-10,armR:10,legL:1,legR:-1},f:{blink:.05,eyeDirY:-.04}},{p:1,a:{torso:0,head:0,armL:-8,armR:8,legL:0,legR:0},f:{blink:0,mouthSmile:.08}}],
 walk:[{p:0,a:{torso:2,head:-2,armL:28,forearmL:-8,armR:-28,forearmR:8,legL:-30,shinL:12,legR:30,shinR:-12}},{p:.25,a:{torso:-2,head:1,armL:0,forearmL:4,armR:0,forearmR:-4,legL:0,shinL:5,legR:0,shinR:-5}},{p:.5,a:{torso:2,head:-2,armL:-28,forearmL:8,armR:28,forearmR:-8,legL:30,shinL:-12,legR:-30,shinR:12}},{p:.75,a:{torso:-2,head:1,armL:0,forearmL:-4,armR:0,forearmR:4,legL:0,shinL:-5,legR:0,shinR:5}},{p:1,a:{torso:2,head:-2,armL:28,forearmL:-8,armR:-28,forearmR:8,legL:-30,shinL:12,legR:30,shinR:-12}}],
 run:[{p:0,a:{torso:12,head:-8,armL:48,armR:-48,forearmL:-35,forearmR:35,legL:-48,legR:48,shinL:30,shinR:-30}},{p:.5,a:{torso:10,head:-6,armL:-48,armR:48,forearmL:35,forearmR:-35,legL:48,legR:-48,shinL:-30,shinR:30}},{p:1,a:{torso:12,head:-8,armL:48,armR:-48,forearmL:-35,forearmR:35,legL:-48,legR:48,shinL:30,shinR:-30}}],
 jump:[{p:0,a:{hips:0,torso:0,armL:-15,armR:15,legL:0,legR:0}},{p:.2,a:{hips:-8,torso:8,armL:-65,armR:65,legL:28,legR:-28,shinL:-12,shinR:12}},{p:.55,a:{hips:5,torso:-5,armL:-95,armR:95,legL:-18,legR:18,shinL:25,shinR:-25}},{p:1,a:{hips:0,torso:0,armL:-15,armR:15,legL:0,legR:0}}],
 talk:[{p:0,a:{head:0,armL:-12,armR:12},f:{mouthOpen:.08,mouthSmile:.25,blink:0}},{p:.25,a:{head:3,armL:-20,armR:18},f:{mouthOpen:.65,jawDrop:.35,mouthSmile:.45,viseme:'A'}},{p:.5,a:{head:-2,armL:-10,armR:8},f:{mouthOpen:.22,jawDrop:.12,viseme:'E'}},{p:.75,a:{head:2,armL:-18,armR:14},f:{mouthOpen:.5,jawDrop:.25,viseme:'O'}},{p:1,a:{head:0,armL:-12,armR:12},f:{mouthOpen:.08,jawDrop:0,viseme:'rest'}}],
 listen:[{p:0,a:{head:0,torso:0,armL:-8,armR:8},f:{eyeDirX:0}},{p:.4,a:{head:9,torso:2,armL:-12,armR:10},f:{eyeDirX:.18,browLeft:.18,browRight:.18}},{p:1,a:{head:5,torso:0,armL:-8,armR:8},f:{eyeDirX:.12}}],
 laugh:[{p:0,a:{head:0,torso:0,armL:-20,armR:20},f:{mouthOpen:.3,mouthSmile:.9}},{p:.25,a:{head:-12,torso:-8,armL:-55,armR:55},f:{mouthOpen:.95,mouthSmile:1,blink:.8,viseme:'A'}},{p:.5,a:{head:8,torso:5,armL:-35,armR:35},f:{mouthOpen:.55,mouthSmile:1,blink:.2}},{p:.75,a:{head:-10,torso:-6,armL:-55,armR:55},f:{mouthOpen:.9,mouthSmile:1,blink:.75}},{p:1,a:{head:0,torso:0,armL:-20,armR:20},f:{mouthOpen:.2,mouthSmile:.7,blink:0}}],
 cry:[{p:0,a:{head:0,torso:0,armL:5,armR:-5},f:{browLeft:-.4,browRight:-.4,mouthSmile:-.7}},{p:.3,a:{head:-10,torso:-4,armL:25,armR:-25},f:{browLeft:-.8,browRight:-.8,mouthOpen:.45,blink:.6}},{p:.65,a:{head:3,torso:3,armL:15,armR:-15},f:{mouthOpen:.3,blink:.2}},{p:1,a:{head:-8,torso:-3,armL:22,armR:-22},f:{mouthOpen:.4,blink:.5}}],
 dance:[{p:0,a:{torso:0,armL:-20,armR:20,legL:-8,legR:8}},{p:.25,a:{torso:-12,armL:-85,armR:35,legL:18,legR:-18}},{p:.5,a:{torso:0,armL:25,armR:-25,legL:-18,legR:18}},{p:.75,a:{torso:12,armL:-35,armR:85,legL:18,legR:-18}},{p:1,a:{torso:0,armL:-20,armR:20,legL:-8,legR:8}}],
 wave:[{p:0,a:{armR:-15,forearmR:15,handR:0}},{p:.25,a:{armR:-70,forearmR:-75,handR:12}},{p:.5,a:{armR:-70,forearmR:-95,handR:-12}},{p:.75,a:{armR:-70,forearmR:-75,handR:12}},{p:1,a:{armR:-15,forearmR:15,handR:0}}],
 point:[{p:0,a:{armR:10,forearmR:15,handR:0,head:0}},{p:.35,a:{armR:-45,forearmR:-70,handR:0,head:5}},{p:1,a:{armR:-45,forearmR:-70,handR:0,head:5}}],
 surprised:[{p:0,a:{armL:-8,armR:8,head:0},f:{browLeft:0,browRight:0,mouthOpen:.05}},{p:.25,a:{armL:-95,armR:95,head:-5},f:{browLeft:.85,browRight:.85,mouthOpen:.9,jawDrop:.85,viseme:'O'}},{p:1,a:{armL:-95,armR:95,head:-5},f:{browLeft:.85,browRight:.85,mouthOpen:.9,jawDrop:.85,viseme:'O'}}]
};

export function createRigMotionKeyframes(duration:number,preset:RigMotionPreset):{bones:BoneKeyframe[];facial:FacialKeyframe[]} {
 const d=Math.max(.1,Number.isFinite(duration)?duration:.1); const points=curves[preset]??curves.idle;
 return {bones:points.map((v,i)=>({id:uid('bone-'+preset,i),time:v.p*d,angles:v.a,easing:'ease-in-out'})),facial:points.filter(v=>v.f).map((v,i)=>({id:uid('face-'+preset,i),time:v.p*d,state:v.f!,easing:'ease-in-out'}))};
}

/** Generate natural periodic blink keyframes across a clip duration (in seconds). */
export function generateNaturalBlinks(duration: number, intervalSec = 3.2, startOffset = 0.9): FacialKeyframe[] {
  const out: FacialKeyframe[] = [];
  const d = Math.max(0.2, Number.isFinite(duration) ? duration : 0.2);
  let i = 0;
  for (let t = startOffset; t + 0.22 < d; t += Math.max(1.2, intervalSec + ((i % 3) - 1) * 0.45)) {
    out.push({ id: uid('blink-open-a', i), time: Number(t.toFixed(3)), state: { blink: 0 }, easing: 'ease-in' });
    out.push({ id: uid('blink-shut', i), time: Number((t + 0.08).toFixed(3)), state: { blink: 1 }, easing: 'ease-in' });
    out.push({ id: uid('blink-open-b', i), time: Number((t + 0.2).toFixed(3)), state: { blink: 0 }, easing: 'ease-out' });
    i += 1;
  }
  return out;
}

/** Deterministic follow-through / overlapping action sway for scarves, hair, capes or tails. */
export function computeSecondaryLag(time: number, velocityX = 0, stiffness = 1, damping = 0.35): number {
  const t = Number.isFinite(time) ? time : 0;
  const wave = Math.sin(t * 4.2 * stiffness) * (1 - clamp(damping, 0, 0.9)) * 8;
  const drag = clamp(-velocityX * 28, -32, 32);
  return Number((drag + wave).toFixed(3));
}

