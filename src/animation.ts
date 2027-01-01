export type Transform = { x: number; y: number; scale: number; rotation: number; opacity: number };
export type TransformKeyframe = Transform & { id: string; time: number };

export const DEFAULT_TRANSFORM: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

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
  const progress = span <= 0 ? 1 : (time - left.time) / span;
  return {
    x: left.x + (right.x - left.x) * progress,
    y: left.y + (right.y - left.y) * progress,
    scale: left.scale + (right.scale - left.scale) * progress,
    rotation: left.rotation + (right.rotation - left.rotation) * progress,
    opacity: left.opacity + (right.opacity - left.opacity) * progress,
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
