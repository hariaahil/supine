import type {
  CameraKeyframe,
  EnvironmentSetting,
  EnvironmentTime,
  SceneSpec,
  ShotSpec,
  ShotType,
  VfxLayer,
} from './types';

export const DEFAULT_CAMERA: CameraKeyframe = {
  id: 'cam-default',
  time: 0,
  x: 0,
  y: 0,
  zoom: 1,
  rotation: 0,
  shake: 0,
  depthOfField: 0,
};

export function createScene(input: {
  id: string;
  actId?: string;
  title: string;
  location: string;
  setting?: EnvironmentSetting;
  timeOfDay?: EnvironmentTime;
  weather?: SceneSpec['weather'];
}): SceneSpec {
  const palette = getEnvironmentPalette(input.timeOfDay ?? 'day');
  return {
    id: input.id,
    actId: input.actId ?? 'act-1',
    title: input.title,
    location: input.location,
    setting: input.setting ?? 'exterior',
    timeOfDay: input.timeOfDay ?? 'day',
    weather: input.weather ?? 'clear',
    parallaxLayers: [
      { id: `${input.id}-sky`, depth: 0.1, color: palette.skyTop },
      { id: `${input.id}-mid`, depth: 0.4, color: palette.hillFar },
      { id: `${input.id}-fg`, depth: 0.8, color: palette.hillNear },
    ],
    props: [],
    vfx: [],
    characterIds: [],
    shots: [],
    status: 'planned',
  };
}

export function getEnvironmentPalette(timeOfDay: EnvironmentTime) {
  switch (timeOfDay) {
    case 'night':
      return { skyTop: '#0d1b2a', skyBottom: '#1b263b', hillFar: '#162c2b', hillNear: '#0f201f', light: '#e0e1dd' };
    case 'sunset':
      return { skyTop: '#3d348b', skyBottom: '#f7b267', hillFar: '#4a4e69', hillNear: '#22223b', light: '#ffd166' };
    case 'dawn':
      return { skyTop: '#457b9d', skyBottom: '#f4a261', hillFar: '#3d6e57', hillNear: '#264653', light: '#ffe5b4' };
    default:
      return { skyTop: '#83b5c1', skyBottom: '#e4d0a0', hillFar: '#527d4c', hillNear: '#315c3e', light: '#ffe4a0' };
  }
}

export function getAutoFramingForShot(shotType: ShotType): Partial<CameraKeyframe> {
  switch (shotType) {
    case 'establishing':
      return { x: 0, y: 0, zoom: 0.9, depthOfField: 0.05 };
    case 'wide':
      return { x: 0, y: 0, zoom: 1.0, depthOfField: 0.1 };
    case 'medium':
      return { x: 0, y: -0.05, zoom: 1.35, depthOfField: 0.2 };
    case 'close-up':
      return { x: 0, y: -0.14, zoom: 1.85, depthOfField: 0.45 };
    case 'over-the-shoulder':
      return { x: -0.08, y: -0.06, zoom: 1.45, depthOfField: 0.35 };
    case 'two-shot':
      return { x: 0, y: -0.04, zoom: 1.2, depthOfField: 0.15 };
  }
}

export function createShot(input: {
  id: string;
  sceneId: string;
  title: string;
  description?: string;
  start: number;
  duration: number;
  shotType?: ShotType;
  characterIds?: string[];
}): ShotSpec {
  const shotType = input.shotType ?? 'medium';
  const framing = getAutoFramingForShot(shotType);
  return {
    id: input.id,
    sceneId: input.sceneId,
    title: input.title,
    description: input.description ?? input.title,
    start: Math.max(0, input.start),
    duration: Math.max(0.5, input.duration),
    shotType,
    characterIds: input.characterIds ?? [],
    dialogueIds: [],
    animationNotes: '',
    cameraDirection: shotType,
    cameraKeyframes: [{ ...DEFAULT_CAMERA, ...framing, id: `${input.id}-cam-0`, time: 0 }],
    transition: 'cut',
    approved: false,
  };
}

export function sampleCamera(keyframes: CameraKeyframe[] = [], time = 0): CameraKeyframe {
  if (!keyframes.length) return { ...DEFAULT_CAMERA };
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return { ...sorted[0] };
  const last = sorted[sorted.length - 1];
  if (time >= last.time) return { ...last };
  const rightIdx = sorted.findIndex(k => k.time >= time);
  const left = sorted[rightIdx - 1];
  const right = sorted[rightIdx];
  const span = right.time - left.time;
  const p = span <= 0 ? 1 : (time - left.time) / span;
  return {
    id: `sample-${time.toFixed(2)}`,
    time,
    x: left.x + (right.x - left.x) * p,
    y: left.y + (right.y - left.y) * p,
    zoom: left.zoom + (right.zoom - left.zoom) * p,
    rotation: left.rotation + (right.rotation - left.rotation) * p,
    shake: left.shake + (right.shake - left.shake) * p,
    depthOfField: left.depthOfField + (right.depthOfField - left.depthOfField) * p,
  };
}

export function renderVfxOverlay(
  ctx: CanvasRenderingContext2D,
  layers: VfxLayer[],
  time: number,
  width: number,
  height: number,
) {
  for (const layer of layers) {
    if (time < layer.start || time >= layer.start + layer.duration) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0.05, layer.intensity));
    if (layer.type === 'rain') {
      ctx.strokeStyle = layer.color ?? 'rgba(180,220,255,0.7)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 40; i++) {
        const x = ((i * 53 + time * 180) % width);
        const y = ((i * 97 + time * 420) % height);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 6, y + 18);
        ctx.stroke();
      }
    } else if (layer.type === 'snow') {
      ctx.fillStyle = layer.color ?? '#ffffff';
      for (let i = 0; i < 36; i++) {
        const x = (i * 71 + Math.sin(time + i) * 18) % width;
        const y = (i * 61 + time * 55) % height;
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (layer.type === 'speed-lines') {
      ctx.strokeStyle = layer.color ?? 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 16; i++) {
        const y = (i / 16) * height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width * 0.25, y);
        ctx.stroke();
      }
    } else if (layer.type === 'glow' || layer.type === 'magic') {
      const grad = ctx.createRadialGradient(width * 0.5, height * 0.45, 8, width * 0.5, height * 0.45, width * 0.45);
      grad.addColorStop(0, layer.color ?? 'rgba(255,220,120,0.45)');
      grad.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }
}
