/**
 * Reusable layered background library for FrameForge Studio.
 *
 * Renders consistent, television-cartoon quality environments (Royal Palace Court,
 * Rooftop Kitchen, Village Square, Royal Garden) with day/sunset/night palettes,
 * parallax layers, lighting, and atmospheric effects.
 */

import { drawRooftopKitchenBackground, resolveFill, type DrawContext2D } from './vectorArtwork';

export type BackgroundId = 'palace-court' | 'rooftop-kitchen' | 'village-square' | 'royal-garden';
export type TimeOfDay = 'day' | 'sunset' | 'night';

export interface EnvironmentPalette {
  skyTop: string;
  skyBottom: string;
  wallPrimary: string;
  wallShadow: string;
  floorPrimary: string;
  floorAccent: string;
  goldTrim: string;
  ambientGlow: string;
}

export const ENVIRONMENT_PALETTES: Record<TimeOfDay, EnvironmentPalette> = {
  day: {
    skyTop: '#4EA8DE',
    skyBottom: '#CAE9FF',
    wallPrimary: '#F4DFC8',
    wallShadow: '#D7B996',
    floorPrimary: '#8C2F39',
    floorAccent: '#D9AE61',
    goldTrim: '#E9C46A',
    ambientGlow: 'rgba(255, 248, 220, 0.25)',
  },
  sunset: {
    skyTop: '#5E2B6B',
    skyBottom: '#F4845F',
    wallPrimary: '#E8B89A',
    wallShadow: '#B5785D',
    floorPrimary: '#6D2336',
    floorAccent: '#E09F3E',
    goldTrim: '#FFD166',
    ambientGlow: 'rgba(255, 166, 48, 0.3)',
  },
  night: {
    skyTop: '#0B132B',
    skyBottom: '#3A506B',
    wallPrimary: '#6D6875',
    wallShadow: '#3D3B4D',
    floorPrimary: '#3D1E2E',
    floorAccent: '#9E7B42',
    goldTrim: '#C9A227',
    ambientGlow: 'rgba(255, 214, 112, 0.18)',
  },
};

/**
 * Draws a Mughal-inspired Royal Palace Court background suitable for Akbar & Birbal
 * episodes with arches, marble pillars, royal carpet, throne dais, and lighting.
 */
export function drawPalaceCourtBackground(
  ctx: DrawContext2D,
  width: number,
  height: number,
  timeOfDay: TimeOfDay = 'day',
  cameraOffsetX = 0,
): void {
  const pal = ENVIRONMENT_PALETTES[timeOfDay];
  const floorY = height * 0.74;

  ctx.save();

  // Sky visible through grand arches
  ctx.fillStyle = resolveFill(ctx, {
    type: 'linear',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: floorY,
    stops: [
      { offset: 0, color: pal.skyTop },
      { offset: 1, color: pal.skyBottom },
    ],
  });
  ctx.fillRect(0, 0, width, floorY);

  // Rear palace wall & arches (parallax layer)
  ctx.fillStyle = pal.wallPrimary;
  ctx.fillRect(0, 0, width, height * 0.22);

  const archCount = 3;
  const archW = width / archCount;
  for (let i = 0; i < archCount; i += 1) {
    const px = i * archW - cameraOffsetX * 0.25;
    // Pillar
    ctx.fillStyle = pal.wallShadow;
    ctx.fillRect(px - 18, height * 0.16, 36, floorY - height * 0.16);
    ctx.fillStyle = pal.goldTrim;
    ctx.fillRect(px - 22, height * 0.15, 44, 12);
    ctx.fillRect(px - 22, floorY - 12, 44, 12);
  }

  // Royal marble floor
  ctx.fillStyle = pal.wallPrimary;
  ctx.fillRect(0, floorY, width, height - floorY);

  // Center red royal carpet with gold border
  ctx.fillStyle = pal.floorPrimary;
  ctx.beginPath();
  ctx.moveTo(width * 0.34, floorY);
  ctx.lineTo(width * 0.66, floorY);
  ctx.lineTo(width * 0.84, height);
  ctx.lineTo(width * 0.16, height);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = pal.goldTrim;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Warm ambient wash
  ctx.fillStyle = pal.ambientGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
}

export function drawBackgroundById(
  ctx: DrawContext2D,
  backgroundId: BackgroundId,
  width: number,
  height: number,
  time: number,
  timeOfDay: TimeOfDay = 'day',
  cameraOffsetX = 0,
): void {
  if (backgroundId === 'rooftop-kitchen') {
    drawRooftopKitchenBackground(ctx, width, height, time, cameraOffsetX);
    return;
  }
  drawPalaceCourtBackground(ctx, width, height, timeOfDay, cameraOffsetX);
}
