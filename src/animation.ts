export type TransformEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold' | 'anticipate' | 'overshoot';
export type Transform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  scaleX?: number;
  scaleY?: number;
  arcOffset?: number;
};
export type TransformKeyframe = Transform & { id: string; time: number; easing?: TransformEasing };

export const DEFAULT_TRANSFORM: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function applyTransformEasing(t: number, easing: TransformEasing = 'linear'): number {
  const p = clamp(t, 0, 1);
  if (easing === 'linear') return p;
  if (easing === 'hold') return p >= 1 ? 1 : 0;
  if (easing === 'ease-in') return p * p * p;
  if (easing === 'ease-out') return 1 - Math.pow(1 - p, 3);
  if (easing === 'anticipate') return p * p * (2.7 * p - 1.7);
  if (easing === 'overshoot') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  }
  return p * p * (3 - 2 * p);
}

/** Volume-preserving squash-and-stretch: amount > 0 stretches vertically, < 0 squashes vertically. */
export function computeSquashStretch(amount: number): { scaleX: number; scaleY: number } {
  const clamped = clamp(finite(amount, 0), -0.6, 0.8);
  const scaleY = 1 + clamped;
  const scaleX = 1 / Math.max(0.4, Math.sqrt(scaleY));
  return { scaleX: Number(scaleX.toFixed(4)), scaleY: Number(scaleY.toFixed(4)) };
}

export function normalizeKeyframes(keyframes: TransformKeyframe[] = []): TransformKeyframe[] {
  return keyframes
    .filter(frame => frame && typeof frame.id === 'string' && Number.isFinite(frame.time) && frame.time >= 0)
    .map(frame => ({
      id: frame.id,
      time: Math.max(0, frame.time),
      x: clamp(finite(frame.x, 0), -2, 2),
      y: clamp(finite(frame.y, 0), -2, 2),
      scale: clamp(finite(frame.scale, 1), 0.05, 10),
      rotation: clamp(finite(frame.rotation, 0), -3600, 3600),
      opacity: clamp(finite(frame.opacity, 1), 0, 1),
      ...(typeof frame.scaleX === 'number' && Number.isFinite(frame.scaleX) ? { scaleX: clamp(frame.scaleX, 0.1, 4) } : {}),
      ...(typeof frame.scaleY === 'number' && Number.isFinite(frame.scaleY) ? { scaleY: clamp(frame.scaleY, 0.1, 4) } : {}),
      ...(typeof frame.arcOffset === 'number' && Number.isFinite(frame.arcOffset) ? { arcOffset: clamp(frame.arcOffset, -1, 1) } : {}),
      ...(frame.easing ? { easing: frame.easing } : {}),
    }))
    .sort((a, b) => a.time - b.time);
}

export function sampleTransform(keyframes: TransformKeyframe[] = [], time = 0): Transform {
  const frames = normalizeKeyframes(keyframes);
  if (!frames.length) return { ...DEFAULT_TRANSFORM };
  if (time <= frames[0].time) return { ...frames[0] };
  const last = frames[frames.length - 1];
  if (time >= last.time) return { ...last };
  const rightIndex = frames.findIndex(frame => frame.time >= time);
  const left = frames[rightIndex - 1];
  const right = frames[rightIndex];
  const span = right.time - left.time;
  const rawProgress = span <= 0 ? 1 : (time - left.time) / span;
  const progress = applyTransformEasing(rawProgress, right.easing ?? 'linear');
  const arc = (right.arcOffset ?? 0) * Math.sin(rawProgress * Math.PI);
  const leftSX = left.scaleX ?? 1;
  const rightSX = right.scaleX ?? 1;
  const leftSY = left.scaleY ?? 1;
  const rightSY = right.scaleY ?? 1;
  const hasSquash = left.scaleX !== undefined || right.scaleX !== undefined || left.scaleY !== undefined || right.scaleY !== undefined;
  return {
    x: left.x + (right.x - left.x) * progress,
    y: left.y + (right.y - left.y) * progress + arc,
    scale: left.scale + (right.scale - left.scale) * progress,
    rotation: left.rotation + (right.rotation - left.rotation) * progress,
    opacity: left.opacity + (right.opacity - left.opacity) * progress,
    ...(hasSquash ? { scaleX: leftSX + (rightSX - leftSX) * progress, scaleY: leftSY + (rightSY - leftSY) * progress } : {}),
  };
}

export function upsertKeyframe(keyframes: TransformKeyframe[] = [], next: TransformKeyframe): TransformKeyframe[] {
  const frames = normalizeKeyframes(keyframes).filter(frame => Math.abs(frame.time - next.time) > 0.0001);
  frames.push({
    ...next,
    time: Math.max(0, finite(next.time, 0)),
    x: clamp(finite(next.x, 0), -2, 2),
    y: clamp(finite(next.y, 0), -2, 2),
    scale: clamp(finite(next.scale, 1), 0.05, 10),
    rotation: clamp(finite(next.rotation, 0), -3600, 3600),
    opacity: clamp(finite(next.opacity, 1), 0, 1),
  });
  return frames.sort((a, b) => a.time - b.time);
}

export type MotionPreset = 'idle' | 'bounce' | 'walk' | 'enter' | 'exit' | 'pulse';

export function createMotionPresetKeyframes(duration: number, preset: MotionPreset): TransformKeyframe[] {
  const d = Math.max(0.1, finite(duration, 0.1));
  const frame = (time: number, transform: Partial<Transform>, index: number): TransformKeyframe => ({
    id: 'motion-' + preset + '-' + index,
    time: clamp(time, 0, d),
    ...DEFAULT_TRANSFORM,
    ...transform,
  });
  const points: Array<[number, Partial<Transform>]> = (() => {
    switch (preset) {
      case 'bounce':
        return [[0, {}], [.25, { y: -.08, scale: 1.05 }], [.5, {}], [.75, { y: -.05, scale: 1.03 }], [1, {}]];
      case 'walk':
        return [[0, { x: -.2 }], [.25, { x: -.1, y: -.025, rotation: -5 }], [.5, { x: 0, rotation: 5 }], [.75, { x: .1, y: -.025, rotation: -5 }], [1, { x: .2 }]];
      case 'enter':
        return [[0, { x: -.7, scale: .8, opacity: 0 }], [.25, { x: -.2, scale: 1.05, opacity: 1 }], [.6, { x: 0, scale: 1 }], [1, { x: 0, scale: 1 }]];
      case 'exit':
        return [[0, {}], [.35, { x: .15 }], [.8, { x: .7, scale: .8, opacity: 0 }], [1, { x: .9, scale: .75, opacity: 0 }]];
      case 'pulse':
        return [[0, {}], [.25, { scale: 1.15 }], [.5, {}], [.75, { scale: 1.15 }], [1, {}]];
      default:
        return [[0, {}], [.5, { y: -.015, scale: 1.025, rotation: 1 }], [1, {}]];
    }
  })();
  return points.map(([progress, transform], index) => frame(progress * d, transform, index));
}
