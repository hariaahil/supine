/**
 * 2D skeletal and frame-by-frame cartoon animation engine.
 *
 * Supports articulated bone rigs, facial expressions, viseme lip-sync,
 * procedural walk/run/jump/fall/turn cycles, anticipation, follow-through,
 * squash & stretch, overlapping action, secondary animation, editable
 * keyframes with easing interpolation, and per-frame overrides.
 */

import type { ExpressionName, FacialRigState, Viseme } from './types';
import {
  drawLimbCapsule,
  resolveFill,
  type CharacterTemplate,
  type DrawContext2D,
} from './vectorArtwork';

export type AnimationCycleType = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'turn' | 'surprise';

export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'overshoot';

export interface CharacterPoseState {
  x: number;
  y: number;
  facing: 1 | -1;
  squashX: number;
  squashY: number;
  hipBounce: number;
  torsoAngle: number;
  headAngle: number;
  armLAngle: number;
  forearmLAngle: number;
  armRAngle: number;
  forearmRAngle: number;
  legLAngle: number;
  shinLAngle: number;
  legRAngle: number;
  shinRAngle: number;
  /** Secondary motion angle for scarf, chef hat, or tail */
  secondaryAngle: number;
  /** Secondary vertical lag for overlapping action */
  secondaryLag: number;
  facial: FacialRigState;
  expression: ExpressionName;
}

export interface PoseKeyframe {
  time: number;
  pose: Partial<CharacterPoseState>;
  easing?: EasingType;
}

export interface CharacterAnimationTrack {
  characterId: string;
  template: CharacterTemplate;
  keyframes: PoseKeyframe[];
  /** Per-frame exact overrides keyed by integer frame number */
  frameOverrides: Record<number, Partial<CharacterPoseState>>;
}

export const DEFAULT_FACIAL_STATE: FacialRigState = {
  blink: 0,
  eyeDirX: 0,
  eyeDirY: 0,
  browLeft: 0,
  browRight: 0,
  mouthOpen: 0.1,
  mouthSmile: 0.25,
  viseme: 'rest',
  jawDrop: 0,
  headTilt: 0,
};

export function createDefaultPose(x = 0, y = 0, facing: 1 | -1 = 1): CharacterPoseState {
  return {
    x,
    y,
    facing,
    squashX: 1,
    squashY: 1,
    hipBounce: 0,
    torsoAngle: 0,
    headAngle: 0,
    armLAngle: 0.12,
    forearmLAngle: 0.2,
    armRAngle: -0.12,
    forearmRAngle: -0.2,
    legLAngle: 0.05,
    shinLAngle: 0.04,
    legRAngle: -0.05,
    shinRAngle: 0.04,
    secondaryAngle: 0,
    secondaryLag: 0,
    facial: { ...DEFAULT_FACIAL_STATE },
    expression: 'neutral',
  };
}

export function applyEasing(t: number, easing: EasingType = 'easeInOut'): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return clamped;
    case 'easeIn':
      return clamped * clamped;
    case 'easeOut':
      return 1 - (1 - clamped) * (1 - clamped);
    case 'overshoot': {
      const s = 1.70158;
      const u = clamped - 1;
      return u * u * ((s + 1) * u + s) + 1;
    }
    case 'easeInOut':
    default:
      return clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
  }
}

export function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Generates an expressive procedural pose for a given cycle at time `t` (seconds).
 * Includes anticipation, follow-through, squash & stretch, and overlapping action.
 */
export function evaluateCyclePose(
  cycle: AnimationCycleType,
  t: number,
  base: Partial<CharacterPoseState> = {},
): CharacterPoseState {
  const pose = { ...createDefaultPose(), ...base, facial: { ...DEFAULT_FACIAL_STATE, ...base.facial } };

  switch (cycle) {
    case 'walk': {
      const phase = t * Math.PI * 2 * 1.8;
      const stride = Math.sin(phase);
      const bounce = Math.abs(Math.cos(phase));
      pose.hipBounce = -bounce * 6;
      pose.torsoAngle = 0.06 + Math.sin(phase) * 0.03;
      pose.headAngle = -0.04 + Math.cos(phase - 0.4) * 0.05;
      pose.legLAngle = stride * 0.55;
      pose.shinLAngle = Math.max(0, -Math.cos(phase) * 0.55);
      pose.legRAngle = -stride * 0.55;
      pose.shinRAngle = Math.max(0, Math.cos(phase) * 0.55);
      pose.armLAngle = -stride * 0.48;
      pose.forearmLAngle = -Math.abs(stride) * 0.25;
      pose.armRAngle = stride * 0.48;
      pose.forearmRAngle = -Math.abs(stride) * 0.25;
      pose.squashY = 1 + (bounce - 0.5) * 0.05;
      pose.squashX = 1 / pose.squashY;
      pose.secondaryAngle = Math.sin(phase - 0.9) * 0.35;
      pose.secondaryLag = Math.cos(phase - 0.6) * 5;
      break;
    }
    case 'run': {
      const phase = t * Math.PI * 2 * 3.2;
      const stride = Math.sin(phase);
      const air = Math.sin(phase * 2);
      pose.hipBounce = -Math.abs(Math.cos(phase)) * 12;
      pose.torsoAngle = 0.28 + Math.sin(phase) * 0.06;
      pose.headAngle = -0.18 + Math.sin(phase - 0.3) * 0.05;
      pose.legLAngle = stride * 0.85;
      pose.shinLAngle = Math.max(0.1, -Math.cos(phase) * 0.95);
      pose.legRAngle = -stride * 0.85;
      pose.shinRAngle = Math.max(0.1, Math.cos(phase) * 0.95);
      pose.armLAngle = -stride * 0.82;
      pose.forearmLAngle = -0.65;
      pose.armRAngle = stride * 0.82;
      pose.forearmRAngle = -0.65;
      pose.squashY = 1 + air * 0.08;
      pose.squashX = 1 / pose.squashY;
      pose.secondaryAngle = -0.7 + Math.sin(phase - 0.8) * 0.45;
      pose.secondaryLag = Math.cos(phase - 0.5) * 8;
      break;
    }
    case 'jump': {
      // Normalized 0..1 jump loop with anticipation, launch stretch, apex, and landing squash
      const u = ((t % 1.2) + 1.2) % 1.2 / 1.2;
      if (u < 0.2) {
        // Anticipation crouch
        const p = u / 0.2;
        pose.squashY = lerpNumber(1, 0.72, p);
        pose.squashX = lerpNumber(1, 1.28, p);
        pose.hipBounce = lerpNumber(0, 14, p);
        pose.torsoAngle = lerpNumber(0, 0.24, p);
        pose.armLAngle = lerpNumber(0.1, 0.9, p);
        pose.armRAngle = lerpNumber(-0.1, 0.9, p);
        pose.secondaryAngle = lerpNumber(0, 0.45, p);
      } else if (u < 0.55) {
        // Launch & rise with stretch
        const p = (u - 0.2) / 0.35;
        const arc = Math.sin(p * Math.PI * 0.5);
        pose.hipBounce = -arc * 88;
        pose.squashY = lerpNumber(1.26, 1.0, p);
        pose.squashX = 1 / pose.squashY;
        pose.torsoAngle = lerpNumber(-0.12, 0.04, p);
        pose.armLAngle = -1.25;
        pose.armRAngle = -1.15;
        pose.legLAngle = -0.35;
        pose.legRAngle = 0.25;
        pose.secondaryAngle = 0.85;
      } else if (u < 0.85) {
        // Descent
        const p = (u - 0.55) / 0.3;
        pose.hipBounce = -(1 - p * p) * 88;
        pose.squashY = lerpNumber(1.0, 1.18, p);
        pose.squashX = 1 / pose.squashY;
        pose.armLAngle = lerpNumber(-1.1, -0.4, p);
        pose.armRAngle = lerpNumber(-1.1, -0.4, p);
        pose.legLAngle = 0.22;
        pose.legRAngle = -0.18;
        pose.secondaryAngle = -0.75;
      } else {
        // Landing squash & settle
        const p = (u - 0.85) / 0.15;
        const settle = Math.sin(p * Math.PI);
        pose.squashY = 1 - settle * 0.24;
        pose.squashX = 1 + settle * 0.22;
        pose.hipBounce = settle * 10;
        pose.secondaryAngle = lerpNumber(-0.5, 0.15, p);
      }
      break;
    }
    case 'fall': {
      const wobble = Math.sin(t * 14);
      pose.torsoAngle = -0.2 + wobble * 0.12;
      pose.armLAngle = -2.2 + wobble * 0.25;
      pose.armRAngle = -2.2 - wobble * 0.25;
      pose.legLAngle = 0.35 + wobble * 0.2;
      pose.legRAngle = -0.35 - wobble * 0.2;
      pose.squashY = 1.12;
      pose.squashX = 0.9;
      pose.secondaryAngle = -0.9 + wobble * 0.35;
      pose.expression = 'scared';
      pose.facial.mouthOpen = 0.85;
      pose.facial.browLeft = 0.7;
      pose.facial.browRight = 0.7;
      break;
    }
    case 'turn': {
      const p = Math.sin(t * Math.PI * 2 * 0.8);
      pose.squashX = Math.max(0.28, Math.abs(p));
      pose.facing = p >= 0 ? 1 : -1;
      pose.secondaryAngle = -p * 0.5;
      break;
    }
    case 'surprise': {
      const shock = Math.abs(Math.sin(t * Math.PI * 2 * 1.5));
      pose.hipBounce = -shock * 18;
      pose.squashY = 1 + shock * 0.16;
      pose.squashX = 1 / pose.squashY;
      pose.armLAngle = -1.6 - shock * 0.4;
      pose.armRAngle = -1.6 - shock * 0.4;
      pose.headAngle = -0.18;
      pose.expression = 'surprised';
      pose.facial.mouthOpen = 0.92;
      pose.facial.browLeft = 0.85;
      pose.facial.browRight = 0.85;
      pose.secondaryAngle = -0.65;
      break;
    }
    case 'idle':
    default: {
      const breathe = Math.sin(t * Math.PI * 2 * 0.55);
      pose.hipBounce = breathe * 2;
      pose.squashY = 1 + breathe * 0.02;
      pose.squashX = 1 / pose.squashY;
      pose.armLAngle = 0.12 + breathe * 0.04;
      pose.armRAngle = -0.12 - breathe * 0.04;
      pose.secondaryAngle = Math.sin(t * 2.2 - 0.5) * 0.15;
      break;
    }
  }

  // Natural periodic eye blink every ~3.2s
  const blinkCycle = ((t % 3.2) + 3.2) % 3.2;
  if (blinkCycle > 3.05) {
    pose.facial.blink = 1 - Math.abs((blinkCycle - 3.125) / 0.075);
  }

  return pose;
}

/**
 * Evaluates a keyframed character track at timestamp `time` and integer `frameNumber`.
 * Exact `frameOverrides[frameNumber]` values take priority over interpolated keyframes.
 */
export function evaluateTrackPose(
  track: CharacterAnimationTrack,
  time: number,
  frameNumber?: number,
): CharacterPoseState {
  const sorted = [...track.keyframes].sort((a, b) => a.time - b.time);
  let result = createDefaultPose();

  if (sorted.length === 1) {
    result = { ...result, ...sorted[0].pose, facial: { ...result.facial, ...sorted[0].pose.facial } };
  } else if (sorted.length >= 2) {
    if (time <= sorted[0].time) {
      result = { ...result, ...sorted[0].pose, facial: { ...result.facial, ...sorted[0].pose.facial } };
    } else if (time >= sorted[sorted.length - 1].time) {
      const last = sorted[sorted.length - 1];
      result = { ...result, ...last.pose, facial: { ...result.facial, ...last.pose.facial } };
    } else {
      let prev = sorted[0];
      let next = sorted[1];
      for (let i = 0; i < sorted.length - 1; i += 1) {
        if (time >= sorted[i].time && time <= sorted[i + 1].time) {
          prev = sorted[i];
          next = sorted[i + 1];
          break;
        }
      }
      const span = Math.max(1e-6, next.time - prev.time);
      const u = applyEasing((time - prev.time) / span, next.easing ?? 'easeInOut');
      const a = { ...result, ...prev.pose, facial: { ...result.facial, ...prev.pose.facial } };
      const b = { ...result, ...next.pose, facial: { ...result.facial, ...next.pose.facial } };
      result = {
        x: lerpNumber(a.x, b.x, u),
        y: lerpNumber(a.y, b.y, u),
        facing: u < 0.5 ? a.facing : b.facing,
        squashX: lerpNumber(a.squashX, b.squashX, u),
        squashY: lerpNumber(a.squashY, b.squashY, u),
        hipBounce: lerpNumber(a.hipBounce, b.hipBounce, u),
        torsoAngle: lerpNumber(a.torsoAngle, b.torsoAngle, u),
        headAngle: lerpNumber(a.headAngle, b.headAngle, u),
        armLAngle: lerpNumber(a.armLAngle, b.armLAngle, u),
        forearmLAngle: lerpNumber(a.forearmLAngle, b.forearmLAngle, u),
        armRAngle: lerpNumber(a.armRAngle, b.armRAngle, u),
        forearmRAngle: lerpNumber(a.forearmRAngle, b.forearmRAngle, u),
        legLAngle: lerpNumber(a.legLAngle, b.legLAngle, u),
        shinLAngle: lerpNumber(a.shinLAngle, b.shinLAngle, u),
        legRAngle: lerpNumber(a.legRAngle, b.legRAngle, u),
        shinRAngle: lerpNumber(a.shinRAngle, b.shinRAngle, u),
        secondaryAngle: lerpNumber(a.secondaryAngle, b.secondaryAngle, u),
        secondaryLag: lerpNumber(a.secondaryLag, b.secondaryLag, u),
        expression: u < 0.5 ? a.expression : b.expression,
        facial: {
          blink: lerpNumber(a.facial.blink, b.facial.blink, u),
          eyeDirX: lerpNumber(a.facial.eyeDirX, b.facial.eyeDirX, u),
          eyeDirY: lerpNumber(a.facial.eyeDirY, b.facial.eyeDirY, u),
          browLeft: lerpNumber(a.facial.browLeft, b.facial.browLeft, u),
          browRight: lerpNumber(a.facial.browRight, b.facial.browRight, u),
          mouthOpen: lerpNumber(a.facial.mouthOpen, b.facial.mouthOpen, u),
          mouthSmile: lerpNumber(a.facial.mouthSmile, b.facial.mouthSmile, u),
          viseme: (u < 0.5 ? a.facial.viseme : b.facial.viseme) as Viseme,
          jawDrop: lerpNumber(a.facial.jawDrop, b.facial.jawDrop, u),
          headTilt: lerpNumber(a.facial.headTilt, b.facial.headTilt, u),
        },
      };
    }
  }

  if (typeof frameNumber === 'number' && track.frameOverrides[frameNumber]) {
    const ov = track.frameOverrides[frameNumber];
    result = {
      ...result,
      ...ov,
      facial: ov.facial ? { ...result.facial, ...ov.facial } : result.facial,
    };
  }

  return result;
}

/**
 * Renders a complete articulated cartoon character onto a Canvas 2D context
 * with layered body parts, shadows, costume accessories, and expressive face.
 */
export function drawCartoonCharacter(
  ctx: DrawContext2D,
  template: CharacterTemplate,
  pose: CharacterPoseState,
): void {
  const { palette: pal, proportions: p } = template;
  const hipY = -(p.legLength + p.shinLength) + pose.hipBounce;

  ctx.save();
  ctx.translate(pose.x, pose.y);

  // Ground contact shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  const shadowScale = Math.max(0.45, 1 - Math.abs(pose.hipBounce) / 140);
  ctx.beginPath();
  ctx.ellipse(0, 4, p.torsoWidth * 0.9 * shadowScale, 8 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Character flip + squash & stretch from ground anchor
  ctx.scale(pose.facing * pose.squashX, pose.squashY);

  // Back leg
  ctx.save();
  ctx.translate(-p.hipWidth * 0.28, hipY);
  ctx.rotate(pose.legLAngle);
  drawLimbCapsule(ctx, p.legLength, p.legThickness, pal.secondary, pal.outline);
  ctx.translate(0, p.legLength);
  ctx.rotate(pose.shinLAngle);
  drawLimbCapsule(ctx, p.shinLength, p.legThickness * 0.9, pal.secondary, pal.outline);
  // Foot
  ctx.fillStyle = pal.accent;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(p.footLength * 0.25, p.shinLength, p.footLength * 0.55, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Back arm
  const shoulderY = hipY - p.torsoHeight + 10;
  ctx.save();
  ctx.translate(-p.torsoWidth * 0.36, shoulderY);
  ctx.rotate(pose.torsoAngle + pose.armLAngle);
  drawLimbCapsule(ctx, p.armLength, p.armThickness, pal.primaryShadow, pal.outline);
  ctx.translate(0, p.armLength);
  ctx.rotate(pose.forearmLAngle);
  drawLimbCapsule(ctx, p.forearmLength, p.armThickness * 0.9, pal.skinShadow, pal.outline);
  ctx.restore();

  // Front leg
  ctx.save();
  ctx.translate(p.hipWidth * 0.28, hipY);
  ctx.rotate(pose.legRAngle);
  drawLimbCapsule(ctx, p.legLength, p.legThickness, pal.secondary, pal.outline);
  ctx.translate(0, p.legLength);
  ctx.rotate(pose.shinRAngle);
  drawLimbCapsule(ctx, p.shinLength, p.legThickness * 0.9, pal.secondary, pal.outline);
  ctx.fillStyle = pal.accent;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(p.footLength * 0.25, p.shinLength, p.footLength * 0.55, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Torso group
  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(pose.torsoAngle);

  // Scarf secondary animation (Bolt)
  if (template.accessory === 'goggles-scarf') {
    ctx.save();
    ctx.translate(-4, -p.torsoHeight + 4);
    ctx.rotate(pose.secondaryAngle - 0.3);
    ctx.fillStyle = pal.accent;
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.quadraticCurveTo(-24, -10 + pose.secondaryLag, -44, 6 + pose.secondaryLag);
    ctx.lineTo(-38, 16 + pose.secondaryLag);
    ctx.quadraticCurveTo(-18, 4, 0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Torso body silhouette
  const torsoGrad = resolveFill(ctx, {
    type: 'linear',
    x0: -p.torsoWidth * 0.5,
    y0: -p.torsoHeight,
    x1: p.torsoWidth * 0.5,
    y1: 0,
    stops: [
      { offset: 0, color: pal.primary },
      { offset: 1, color: pal.primaryShadow },
    ],
  });
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  if (template.silhouette === 'stout-chef') {
    ctx.ellipse(0, -p.torsoHeight * 0.45, p.torsoWidth * 0.62, p.torsoHeight * 0.58, 0, 0, Math.PI * 2);
  } else {
    ctx.moveTo(-p.torsoWidth * 0.42, 0);
    ctx.bezierCurveTo(-p.torsoWidth * 0.52, -p.torsoHeight * 0.5, -p.torsoWidth * 0.58, -p.torsoHeight, 0, -p.torsoHeight);
    ctx.bezierCurveTo(p.torsoWidth * 0.58, -p.torsoHeight, p.torsoWidth * 0.52, -p.torsoHeight * 0.5, p.torsoWidth * 0.42, 0);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Apron accent (Miso)
  if (template.accessory === 'chef-hat-apron') {
    ctx.fillStyle = pal.secondary;
    ctx.fillRect(-p.torsoWidth * 0.36, -p.torsoHeight * 0.48, p.torsoWidth * 0.72, p.torsoHeight * 0.5);
    ctx.strokeRect(-p.torsoWidth * 0.36, -p.torsoHeight * 0.48, p.torsoWidth * 0.72, p.torsoHeight * 0.5);
  }

  // Head group
  ctx.save();
  ctx.translate(0, -p.torsoHeight - p.neckLength);
  ctx.rotate(pose.headAngle + pose.facial.headTilt);

  // Cat ears (Miso)
  if (template.earStyle === 'cat') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = pal.skin;
      ctx.strokeStyle = pal.outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(side * p.headWidth * 0.2, -p.headHeight * 0.75);
      ctx.lineTo(side * p.headWidth * 0.46, -p.headHeight * 1.18);
      ctx.lineTo(side * p.headWidth * 0.48, -p.headHeight * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Head base
  ctx.fillStyle = pal.skin;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(0, -p.headHeight * 0.5, p.headWidth * 0.5, p.headHeight * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair / Goggles (Bolt) or Chef Hat (Miso)
  if (template.accessory === 'goggles-scarf') {
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.ellipse(-2, -p.headHeight * 0.78, p.headWidth * 0.54, p.headHeight * 0.3, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Goggle strap & lenses
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(-6, -p.headHeight * 0.76, 8, 0, Math.PI * 2);
    ctx.arc(10, -p.headHeight * 0.76, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (template.accessory === 'chef-hat-apron') {
    ctx.save();
    ctx.translate(0, -p.headHeight * 0.9);
    ctx.rotate(pose.secondaryAngle * 0.35);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.rect(-18, -14, 36, 16);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-10, -20, 12, 0, Math.PI * 2);
    ctx.arc(0, -26, 14, 0, Math.PI * 2);
    ctx.arc(10, -20, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Expressive Eyes
  const eyeY = -p.headHeight * 0.52;
  const openFactor = Math.max(0.08, 1 - pose.facial.blink);
  for (const offsetX of [-8, 11]) {
    ctx.fillStyle = pal.eyeWhite;
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(offsetX, eyeY, 6.5, 7.5 * openFactor, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (openFactor > 0.25) {
      ctx.fillStyle = pal.iris;
      ctx.beginPath();
      ctx.arc(offsetX + pose.facial.eyeDirX * 2.5, eyeY + pose.facial.eyeDirY * 2.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Eyebrows
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-14, eyeY - 10 - pose.facial.browLeft * 5);
  ctx.lineTo(-2, eyeY - 9 - pose.facial.browLeft * 2);
  ctx.moveTo(5, eyeY - 9 - pose.facial.browRight * 2);
  ctx.lineTo(17, eyeY - 10 - pose.facial.browRight * 5);
  ctx.stroke();

  // Mouth / Viseme
  const mouthY = -p.headHeight * 0.24;
  ctx.strokeStyle = pal.outline;
  ctx.fillStyle = '#5D1A23';
  ctx.lineWidth = 2.2;
  if (pose.facial.mouthOpen > 0.25 || pose.facial.viseme === 'O' || pose.facial.viseme === 'A') {
    const ry = 3 + pose.facial.mouthOpen * 7;
    ctx.beginPath();
    ctx.ellipse(3, mouthY, 8, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-5, mouthY);
    ctx.quadraticCurveTo(3, mouthY + pose.facial.mouthSmile * 10, 11, mouthY - pose.facial.mouthSmile * 2);
    ctx.stroke();
  }

  ctx.restore(); // end head

  // Front arm
  ctx.save();
  ctx.translate(p.torsoWidth * 0.36, -p.torsoHeight + 10);
  ctx.rotate(pose.armRAngle);
  drawLimbCapsule(ctx, p.armLength, p.armThickness, pal.primary, pal.outline);
  ctx.translate(0, p.armLength);
  ctx.rotate(pose.forearmRAngle);
  drawLimbCapsule(ctx, p.forearmLength, p.armThickness * 0.9, pal.skin, pal.outline);
  ctx.restore();

  ctx.restore(); // end torso
  ctx.restore(); // end character
}
