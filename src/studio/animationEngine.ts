import type { Transform, TransformKeyframe } from '../animation';
import { DEFAULT_TRANSFORM, normalizeKeyframes, sampleTransform } from '../animation';
import type { LipSyncCue, Viseme } from './types';

export type ExtendedMotionPreset =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'sit'
  | 'stand'
  | 'fall'
  | 'get-up'
  | 'turn'
  | 'look-around'
  | 'talk'
  | 'listen'
  | 'laugh'
  | 'cry'
  | 'fight'
  | 'dance'
  | 'bounce'
  | 'enter'
  | 'exit'
  | 'pulse';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const PRESET_CURVES: Record<ExtendedMotionPreset, Array<[number, Partial<Transform>]>> = {
  idle: [[0, {}], [0.5, { y: -0.015, scale: 1.02, rotation: 1 }], [1, {}]],
  walk: [[0, { x: -0.2 }], [0.25, { x: -0.1, y: -0.025, rotation: -4 }], [0.5, { x: 0, rotation: 4 }], [0.75, { x: 0.1, y: -0.025, rotation: -4 }], [1, { x: 0.2 }]],
  run: [[0, { x: -0.35, rotation: 8 }], [0.25, { x: -0.15, y: -0.06, rotation: 12 }], [0.5, { x: 0, rotation: 6 }], [0.75, { x: 0.15, y: -0.06, rotation: 12 }], [1, { x: 0.35, rotation: 8 }]],
  jump: [[0, { y: 0, scale: 1 }], [0.2, { y: 0.04, scale: 0.92 }], [0.5, { y: -0.24, scale: 1.08 }], [0.82, { y: 0.03, scale: 0.94 }], [1, { y: 0, scale: 1 }]],
  sit: [[0, { y: 0 }], [0.4, { y: 0.12, scale: 0.96, rotation: -3 }], [1, { y: 0.12, scale: 0.96 }]],
  stand: [[0, { y: 0.12, scale: 0.96 }], [0.45, { y: -0.02, scale: 1.03 }], [1, { y: 0, scale: 1 }]],
  fall: [[0, { y: 0, rotation: 0 }], [0.3, { y: -0.04, rotation: -12 }], [0.75, { y: 0.22, rotation: 82 }], [1, { y: 0.22, rotation: 90 }]],
  'get-up': [[0, { y: 0.22, rotation: 90 }], [0.45, { y: 0.1, rotation: 35 }], [0.8, { y: -0.02, rotation: -4 }], [1, { y: 0, rotation: 0 }]],
  turn: [[0, { scale: 1 }], [0.5, { scale: 0.18, y: -0.01 }], [1, { scale: 1 }]],
  'look-around': [[0, { rotation: 0 }], [0.3, { rotation: -8, x: -0.02 }], [0.7, { rotation: 8, x: 0.02 }], [1, { rotation: 0 }]],
  talk: [[0, {}], [0.2, { y: -0.015, scale: 1.03 }], [0.4, { y: 0, scale: 1 }], [0.65, { y: -0.02, rotation: 3 }], [1, {}]],
  listen: [[0, {}], [0.35, { rotation: 4, y: 0.01 }], [0.7, { rotation: 2 }], [1, {}]],
  laugh: [[0, {}], [0.2, { y: -0.04, rotation: -6, scale: 1.06 }], [0.4, { y: 0.01, rotation: 6 }], [0.6, { y: -0.04, rotation: -6, scale: 1.06 }], [0.8, { y: 0.01, rotation: 4 }], [1, {}]],
  cry: [[0, {}], [0.3, { y: 0.03, rotation: -5, scale: 0.96 }], [0.6, { y: 0.05, rotation: 3, scale: 0.95 }], [1, { y: 0.03, rotation: -4, scale: 0.96 }]],
  fight: [[0, { x: -0.05 }], [0.2, { x: -0.1, rotation: -12, scale: 0.96 }], [0.4, { x: 0.18, rotation: 15, scale: 1.1 }], [0.7, { x: 0.05, rotation: -4 }], [1, { x: 0 }]],
  dance: [[0, {}], [0.2, { x: -0.08, y: -0.04, rotation: -10 }], [0.4, { x: 0, y: 0, rotation: 0 }], [0.6, { x: 0.08, y: -0.04, rotation: 10 }], [0.8, { x: 0, y: -0.06, scale: 1.08 }], [1, {}]],
  bounce: [[0, {}], [0.25, { y: -0.08, scale: 1.05 }], [0.5, {}], [0.75, { y: -0.05, scale: 1.03 }], [1, {}]],
  enter: [[0, { x: -0.7, scale: 0.8, opacity: 0 }], [0.25, { x: -0.2, scale: 1.05, opacity: 1 }], [0.6, { x: 0, scale: 1 }], [1, { x: 0, scale: 1 }]],
  exit: [[0, {}], [0.35, { x: 0.15 }], [0.8, { x: 0.7, scale: 0.8, opacity: 0 }], [1, { x: 0.9, scale: 0.75, opacity: 0 }]],
  pulse: [[0, {}], [0.25, { scale: 1.15 }], [0.5, {}], [0.75, { scale: 1.15 }], [1, {}]],
};

export function createExtendedMotionKeyframes(
  duration: number,
  preset: ExtendedMotionPreset,
  idPrefix = `motion-${preset}`,
): TransformKeyframe[] {
  const d = Math.max(0.1, Number.isFinite(duration) ? duration : 0.1);
  const points = PRESET_CURVES[preset] ?? PRESET_CURVES.idle;
  return points.map(([progress, transform], index) => ({
    id: `${idPrefix}-${index}`,
    time: clamp(progress * d, 0, d),
    ...DEFAULT_TRANSFORM,
    ...transform,
  }));
}

export function blendKeyframes(
  a: TransformKeyframe[],
  b: TransformKeyframe[],
  weight = 0.5,
  duration = 2,
  samples = 5,
): TransformKeyframe[] {
  const w = clamp(weight, 0, 1);
  const d = Math.max(0.1, duration);
  const normA = normalizeKeyframes(a);
  const normB = normalizeKeyframes(b);
  const count = Math.max(2, samples);
  const result: TransformKeyframe[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * d;
    const ta = sampleTransform(normA, t);
    const tb = sampleTransform(normB, t);
    result.push({
      id: `blend-${i}`,
      time: t,
      x: ta.x + (tb.x - ta.x) * w,
      y: ta.y + (tb.y - ta.y) * w,
      scale: ta.scale + (tb.scale - ta.scale) * w,
      rotation: ta.rotation + (tb.rotation - ta.rotation) * w,
      opacity: ta.opacity + (tb.opacity - ta.opacity) * w,
    });
  }
  return result;
}

function charToViseme(ch: string): { viseme: Viseme; phoneme: string } {
  const c = ch.toLowerCase();
  if (c === 'a') return { viseme: 'A', phoneme: 'AA' };
  if (c === 'e') return { viseme: 'E', phoneme: 'EH' };
  if (c === 'i' || c === 'y') return { viseme: 'I', phoneme: 'IH' };
  if (c === 'o') return { viseme: 'O', phoneme: 'OW' };
  if (c === 'u' || c === 'w') return { viseme: 'U', phoneme: 'UW' };
  if (c === 'm' || c === 'b' || c === 'p') return { viseme: 'M', phoneme: 'M' };
  if (c === 'f' || c === 'v') return { viseme: 'F', phoneme: 'F' };
  if (c === 'l' || c === 'n' || c === 'd' || c === 't') return { viseme: 'L', phoneme: 'L' };
  if (c === 's' || c === 'z' || c === 'c') return { viseme: 'SH', phoneme: 'S' };
  if (c === 'h') return { viseme: 'TH', phoneme: 'HH' };
  return { viseme: 'rest', phoneme: 'SIL' };
}

export function generateLipSyncCues(text: string, start = 0, duration = 2): LipSyncCue[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const d = Math.max(0.2, duration);
  const chars = cleaned.split('');
  const step = d / chars.length;
  const cues: LipSyncCue[] = [];
  for (let i = 0; i < chars.length; i++) {
    const { viseme, phoneme } = charToViseme(chars[i]);
    const intensity = viseme === 'rest' ? 0 : viseme === 'A' || viseme === 'O' ? 1 : 0.72;
    const prev = cues[cues.length - 1];
    if (prev && prev.viseme === viseme) {
      prev.duration += step;
    } else {
      cues.push({
        time: Number((start + i * step).toFixed(3)),
        duration: Number(step.toFixed(3)),
        viseme,
        phoneme,
        intensity,
      });
    }
  }
  return cues;
}

export function sampleVisemeAtTime(cues: LipSyncCue[], time: number): Viseme {
  const cue = cues.find(c => time >= c.time && time < c.time + c.duration);
  return cue?.viseme ?? 'rest';
}
