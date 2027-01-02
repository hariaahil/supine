/**
 * Programmatic Canvas 2D vector artwork engine for FrameForge Studio.
 *
 * Provides reusable Bézier path primitives, layered rendering helpers,
 * gradients, shadows, lighting, detailed backgrounds, props, FX, and
 * distinct original character designs with unique silhouettes, proportions,
 * costumes, and colour palettes.
 *
 * Zero external image-generation APIs. Zero Python runtime dependencies.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface CubicBezierSegment {
  cp1: Vec2;
  cp2: Vec2;
  end: Vec2;
}

export interface VectorPathData {
  start: Vec2;
  segments: CubicBezierSegment[];
  closed?: boolean;
}

export interface GradientStop {
  offset: number;
  color: string;
}

export interface LinearGradientSpec {
  type: 'linear';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stops: GradientStop[];
}

export interface RadialGradientSpec {
  type: 'radial';
  x0: number;
  y0: number;
  r0: number;
  x1: number;
  y1: number;
  r1: number;
  stops: GradientStop[];
}

export type FillSpec = string | LinearGradientSpec | RadialGradientSpec;

export interface ShadowSpec {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export interface StrokeSpec {
  color: string;
  width: number;
  lineCap?: CanvasLineCap;
  lineJoin?: CanvasLineJoin;
}

export interface CharacterPalette {
  skin: string;
  skinShadow: string;
  hair: string;
  hairHighlight: string;
  primary: string;
  primaryShadow: string;
  secondary: string;
  accent: string;
  outline: string;
  eyeWhite: string;
  iris: string;
}

export interface CharacterProportions {
  headWidth: number;
  headHeight: number;
  neckLength: number;
  torsoWidth: number;
  torsoHeight: number;
  hipWidth: number;
  armLength: number;
  forearmLength: number;
  armThickness: number;
  legLength: number;
  shinLength: number;
  legThickness: number;
  footLength: number;
}

export interface CharacterTemplate {
  id: string;
  name: string;
  silhouette: 'lanky-runner' | 'stout-chef' | 'round-bot' | 'custom';
  palette: CharacterPalette;
  proportions: CharacterProportions;
  accessory: 'goggles-scarf' | 'chef-hat-apron' | 'antenna-cape' | 'none';
  earStyle: 'human' | 'cat' | 'robot' | 'pointed';
}

/**
 * Distinct original character templates with genuinely different silhouettes,
 * proportions, costumes, and colour palettes.
 */
export const ORIGINAL_CHARACTER_TEMPLATES: Record<string, CharacterTemplate> = {
  bolt: {
    id: 'bolt',
    name: 'Bolt',
    silhouette: 'lanky-runner',
    palette: {
      skin: '#F3B88C',
      skinShadow: '#D88D60',
      hair: '#1D2B44',
      hairHighlight: '#3E6599',
      primary: '#E63946',
      primaryShadow: '#A91E2A',
      secondary: '#1F3A5F',
      accent: '#FFD166',
      outline: '#161B26',
      eyeWhite: '#FFFFFF',
      iris: '#00A8E8',
    },
    proportions: {
      headWidth: 46,
      headHeight: 52,
      neckLength: 10,
      torsoWidth: 34,
      torsoHeight: 56,
      hipWidth: 30,
      armLength: 32,
      forearmLength: 30,
      armThickness: 11,
      legLength: 38,
      shinLength: 38,
      legThickness: 13,
      footLength: 24,
    },
    accessory: 'goggles-scarf',
    earStyle: 'human',
  },
  miso: {
    id: 'miso',
    name: 'Miso',
    silhouette: 'stout-chef',
    palette: {
      skin: '#E09F5A',
      skinShadow: '#B87635',
      hair: '#6B3E26',
      hairHighlight: '#9A6340',
      primary: '#F8F9FA',
      primaryShadow: '#D8DFE6',
      secondary: '#2B5B6C',
      accent: '#FF7B54',
      outline: '#231A14',
      eyeWhite: '#FFFDF5',
      iris: '#3A9D5D',
    },
    proportions: {
      headWidth: 58,
      headHeight: 48,
      neckLength: 6,
      torsoWidth: 56,
      torsoHeight: 48,
      hipWidth: 52,
      armLength: 24,
      forearmLength: 22,
      armThickness: 15,
      legLength: 24,
      shinLength: 22,
      legThickness: 16,
      footLength: 20,
    },
    accessory: 'chef-hat-apron',
    earStyle: 'cat',
  },
};

export interface DrawContext2D {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number, startAngle: number, endAngle: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

export function resolveFill(ctx: DrawContext2D, fill: FillSpec): string | CanvasGradient {
  if (typeof fill === 'string') return fill;
  if (fill.type === 'linear') {
    const grad = ctx.createLinearGradient(fill.x0, fill.y0, fill.x1, fill.y1);
    for (const stop of fill.stops) grad.addColorStop(stop.offset, stop.color);
    return grad;
  }
  const grad = ctx.createRadialGradient(fill.x0, fill.y0, fill.r0, fill.x1, fill.y1, fill.r1);
  for (const stop of fill.stops) grad.addColorStop(stop.offset, stop.color);
  return grad;
}

export function applyShadow(ctx: DrawContext2D, shadow?: ShadowSpec): void {
  if (!shadow) return;
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur;
  ctx.shadowOffsetX = shadow.offsetX;
  ctx.shadowOffsetY = shadow.offsetY;
}

export function traceVectorPath(ctx: DrawContext2D, path: VectorPathData): void {
  ctx.beginPath();
  ctx.moveTo(path.start.x, path.start.y);
  for (const seg of path.segments) {
    ctx.bezierCurveTo(seg.cp1.x, seg.cp1.y, seg.cp2.x, seg.cp2.y, seg.end.x, seg.end.y);
  }
  if (path.closed) ctx.closePath();
}

export function drawVectorPath(
  ctx: DrawContext2D,
  path: VectorPathData,
  options: { fill?: FillSpec; stroke?: StrokeSpec; shadow?: ShadowSpec; alpha?: number },
): void {
  ctx.save();
  if (typeof options.alpha === 'number') ctx.globalAlpha *= options.alpha;
  applyShadow(ctx, options.shadow);
  traceVectorPath(ctx, path);
  if (options.fill) {
    ctx.fillStyle = resolveFill(ctx, options.fill);
    ctx.fill();
  }
  if (options.stroke) {
    ctx.strokeStyle = options.stroke.color;
    ctx.lineWidth = options.stroke.width;
    ctx.lineCap = options.stroke.lineCap ?? 'round';
    ctx.lineJoin = options.stroke.lineJoin ?? 'round';
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a tapered cartoon limb segment using Bézier curves and clean ink outlines.
 */
export function drawLimbCapsule(
  ctx: DrawContext2D,
  length: number,
  thickness: number,
  fill: FillSpec,
  outlineColor: string,
  outlineWidth = 2.5,
): void {
  const half = thickness * 0.5;
  const endHalf = thickness * 0.4;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.bezierCurveTo(-half, length * 0.35, -endHalf, length * 0.7, -endHalf, length);
  ctx.arc(0, length, endHalf, Math.PI, 0);
  ctx.bezierCurveTo(endHalf, length * 0.7, half, length * 0.35, half, 0);
  ctx.arc(0, 0, half, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle = resolveFill(ctx, fill);
  ctx.fill();
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = outlineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a layered midnight rooftop dumpling-shop background with sky gradient,
 * glowing moon, skyline parallax silhouettes, lanterns, and warm rim lighting.
 */
export function drawRooftopKitchenBackground(
  ctx: DrawContext2D,
  width: number,
  height: number,
  time: number,
  cameraOffsetX = 0,
): void {
  ctx.save();

  // Sky gradient
  const sky = resolveFill(ctx, {
    type: 'linear',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: height,
    stops: [
      { offset: 0, color: '#0B132B' },
      { offset: 0.48, color: '#1C2541' },
      { offset: 0.78, color: '#3A506B' },
      { offset: 1, color: '#27293D' },
    ],
  });
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Twinkling stars
  for (let i = 0; i < 28; i += 1) {
    const sx = ((i * 97 + 41) % width + width) % width;
    const sy = ((i * 53 + 19) % Math.floor(height * 0.45));
    const twinkle = 0.45 + 0.55 * Math.sin(time * 2.4 + i * 1.7);
    ctx.save();
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = '#FFF9DB';
    ctx.beginPath();
    ctx.arc(sx, sy, (i % 3 === 0 ? 2.1 : 1.2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Glowing full moon
  const moonX = width * 0.78 - cameraOffsetX * 0.08;
  const moonY = height * 0.2;
  const moonGlow = resolveFill(ctx, {
    type: 'radial',
    x0: moonX,
    y0: moonY,
    r0: height * 0.04,
    x1: moonX,
    y1: moonY,
    r1: height * 0.24,
    stops: [
      { offset: 0, color: 'rgba(255, 243, 196, 0.95)' },
      { offset: 0.45, color: 'rgba(255, 232, 163, 0.28)' },
      { offset: 1, color: 'rgba(255, 232, 163, 0)' },
    ],
  });
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(moonX, moonY, height * 0.24, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFF3C4';
  ctx.beginPath();
  ctx.arc(moonX, moonY, height * 0.085, 0, Math.PI * 2);
  ctx.fill();

  // Far city skyline (parallax layer 1)
  ctx.fillStyle = '#141B30';
  const farBuildings = [
    { x: -40, w: 90, h: 0.34 },
    { x: 45, w: 70, h: 0.46 },
    { x: 110, w: 110, h: 0.31 },
    { x: 215, w: 65, h: 0.52 },
    { x: 275, w: 120, h: 0.38 },
    { x: 390, w: 80, h: 0.44 },
    { x: 465, w: 130, h: 0.29 },
    { x: 590, w: 95, h: 0.48 },
    { x: 680, w: 110, h: 0.36 },
  ];
  const groundY = height * 0.78;
  for (const b of farBuildings) {
    const bx = (b.x / 720) * width - cameraOffsetX * 0.2;
    const bw = (b.w / 720) * width;
    const bh = b.h * height;
    ctx.fillRect(bx, groundY - bh, bw, bh);
  }

  // Rooftop ledge and tiled deck
  const deckGrad = resolveFill(ctx, {
    type: 'linear',
    x0: 0,
    y0: groundY,
    x1: 0,
    y1: height,
    stops: [
      { offset: 0, color: '#4A3F55' },
      { offset: 0.25, color: '#332C3D' },
      { offset: 1, color: '#1F1A26' },
    ],
  });
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, groundY, width, height - groundY);

  // Warm rim highlight along rooftop edge
  ctx.fillStyle = '#FFB703';
  ctx.fillRect(0, groundY - 3, width, 4);

  // String lanterns swaying gently (secondary environmental motion)
  const lanternCount = 5;
  for (let i = 0; i < lanternCount; i += 1) {
    const lx = ((i + 0.5) / lanternCount) * width - cameraOffsetX * 0.45;
    const sag = Math.sin((i / (lanternCount - 1)) * Math.PI) * (height * 0.055);
    const sway = Math.sin(time * 2.1 + i * 1.1) * 5;
    const ly = height * 0.14 + sag;

    ctx.strokeStyle = '#161B26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx + sway * 0.4, ly);
    ctx.stroke();

    // Lantern glow
    const glow = resolveFill(ctx, {
      type: 'radial',
      x0: lx + sway,
      y0: ly + 12,
      r0: 4,
      x1: lx + sway,
      y1: ly + 12,
      r1: 38,
      stops: [
        { offset: 0, color: 'rgba(255, 166, 48, 0.72)' },
        { offset: 1, color: 'rgba(255, 111, 0, 0)' },
      ],
    });
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx + sway, ly + 12, 38, 0, Math.PI * 2);
    ctx.fill();

    // Lantern body
    ctx.fillStyle = i % 2 === 0 ? '#FF595E' : '#FFCA3A';
    ctx.strokeStyle = '#231A14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(lx + sway, ly + 12, 12, 16, sway * 0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Steaming dumpling pot prop on right side
  const potX = width * 0.82 - cameraOffsetX * 0.85;
  const potY = groundY;
  ctx.fillStyle = '#5C3D2E';
  ctx.fillRect(potX - 38, potY - 22, 76, 22);
  ctx.strokeStyle = '#161B26';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.rect(potX - 38, potY - 22, 76, 22);
  ctx.stroke();

  // Rising steam puffs
  for (let s = 0; s < 3; s += 1) {
    const phase = (time * 0.9 + s * 0.33) % 1;
    const sy = potY - 28 - phase * 62;
    const sx = potX + Math.sin(time * 3 + s * 2.1) * 10;
    ctx.save();
    ctx.globalAlpha = (1 - phase) * 0.48;
    ctx.fillStyle = '#F8F9FA';
    ctx.beginPath();
    ctx.arc(sx, sy, 8 + phase * 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}
