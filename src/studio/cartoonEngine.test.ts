import { describe, expect, it } from 'vitest';
import {
  ORIGINAL_CHARACTER_TEMPLATES,
  base64ToUint8Array,
  createDefaultPose,
  encodeRgbaToPng,
  evaluateCyclePose,
  evaluateTrackPose,
  ingestFrameSequenceViaMcp,
  inspectPngBinary,
  inspectRenderedSequence,
  renderBinaryFrameSequence,
  uint8ArrayToBase64,
} from './index';
import { createInitialStudioDocument, executeMcpTool } from './mcpRegistry';

/**
 * Deterministic headless RGBA rasterizer that renders an animated two-character
 * cartoon scene (Bolt running across the rooftop toward Miso the chef cat)
 * directly from the skeletal animation pose states.
 */
function rasterizeProofFrame(
  frameNumber: number,
  time: number,
  width: number,
  height: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const boltPose = evaluateCyclePose('run', time, { x: 10 + (frameNumber / 60) * (width - 30) });
  const misoPose = evaluateCyclePose('surprise', time, { x: width * 0.72 });

  const boltX = boltPose.x;
  const boltY = height * 0.62 + boltPose.hipBounce * 0.15;
  const misoX = misoPose.x;
  const misoY = height * 0.64 + misoPose.hipBounce * 0.1;

  for (let y = 0; y < height; y += 1) {
    const skyT = y / height;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      // Midnight rooftop sky gradient
      let r = Math.round(14 + skyT * 36);
      let g = Math.round(22 + skyT * 42);
      let b = Math.round(48 + skyT * 52);

      // Rooftop deck
      if (y > height * 0.76) {
        r = 68; g = 56; b = 82;
      } else if (y > height * 0.74) {
        // Warm rim light
        r = 255; g = 183; b = 3;
      }

      // Glowing moon
      const mdx = x - width * 0.78;
      const mdy = y - height * 0.22;
      if (mdx * mdx + mdy * mdy < 16) {
        r = 255; g = 243; b = 196;
      }

      // Bolt silhouette (crimson runner with squash & stretch)
      const bdx = (x - boltX) / (4 * boltPose.squashX);
      const bdy = (y - boltY) / (7 * boltPose.squashY);
      if (bdx * bdx + bdy * bdy <= 1) {
        r = 230; g = 57; b = 70;
      }

      // Miso silhouette (stout white/teal chef cat)
      const sdx = (x - misoX) / (5 * misoPose.squashX);
      const sdy = (y - misoY) / (6 * misoPose.squashY);
      if (sdx * sdx + sdy * sdy <= 1) {
        r = 248; g = 249; b = 250;
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

describe('2D cartoon animation engine', () => {
  it('provides genuinely distinct original character templates', () => {
    const bolt = ORIGINAL_CHARACTER_TEMPLATES.bolt;
    const miso = ORIGINAL_CHARACTER_TEMPLATES.miso;
    expect(bolt.silhouette).not.toBe(miso.silhouette);
    expect(bolt.palette.primary).not.toBe(miso.palette.primary);
    expect(bolt.accessory).not.toBe(miso.accessory);
    expect(bolt.earStyle).not.toBe(miso.earStyle);
    expect(bolt.proportions.torsoWidth).not.toBe(miso.proportions.torsoWidth);
  });

  it('evaluates procedural animation cycles with squash/stretch and secondary motion', () => {
    const walk = evaluateCyclePose('walk', 0.25);
    const run = evaluateCyclePose('run', 0.25);
    const jump = evaluateCyclePose('jump', 0.12);
    expect(walk.legLAngle).not.toBe(0);
    expect(Math.abs(run.torsoAngle)).toBeGreaterThan(Math.abs(walk.torsoAngle));
    expect(jump.squashY).toBeLessThan(1); // anticipation crouch
    expect(jump.squashX).toBeGreaterThan(1);
  });

  it('interpolates keyframes and applies per-frame overrides', () => {
    const track = {
      characterId: 'bolt',
      template: ORIGINAL_CHARACTER_TEMPLATES.bolt,
      keyframes: [
        { time: 0, pose: { x: 100, y: 200 } },
        { time: 1, pose: { x: 300, y: 200 }, easing: 'linear' as const },
      ],
      frameOverrides: {
        12: { x: 999, expression: 'surprised' as const },
      },
    };
    const mid = evaluateTrackPose(track, 0.5, 10);
    expect(mid.x).toBeCloseTo(200, 1);
    const overridden = evaluateTrackPose(track, 0.5, 12);
    expect(overridden.x).toBe(999);
    expect(overridden.expression).toBe('surprised');
    expect(createDefaultPose().facing).toBe(1);
  });

  it('encodes valid RGBA PNG binaries and round-trips through base64', () => {
    const width = 16;
    const height = 12;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 255;
      rgba[i + 1] = 120;
      rgba[i + 2] = 40;
      rgba[i + 3] = 255;
    }
    const png = encodeRgbaToPng(rgba, width, height);
    const header = inspectPngBinary(png);
    expect(header.valid).toBe(true);
    expect(header.width).toBe(width);
    expect(header.height).toBe(height);
    expect(header.bitDepth).toBe(8);
    expect(header.colorType).toBe(6);

    const b64 = uint8ArrayToBase64(png);
    const decoded = base64ToUint8Array(b64);
    expect(decoded.length).toBe(png.length);
    expect(decoded[0]).toBe(137);
  });

  it('renders 60 frames at 24 FPS, ingests in 2 MCP batches without duplicates, and passes visual QA', async () => {
    const width = 64;
    const height = 36;
    const fps = 24;
    const totalFrames = 60; // > 48 to prove multi-batch ingestion

    const frames = await renderBinaryFrameSequence({
      width,
      height,
      fps,
      totalFrames,
      batchSize: 48,
      retainRgba: true,
      renderPixels: rasterizeProofFrame,
    });
    expect(frames).toHaveLength(60);
    expect(frames[0].time).toBe(0);
    expect(frames[24].time).toBeCloseTo(1, 5);

    // Visual QA on every rendered frame
    const qa = inspectRenderedSequence(frames, { expectedWidth: width, expectedHeight: height, fps });
    expect(qa.passed).toBe(true);
    expect(qa.errorCount).toBe(0);
    expect(qa.totalFrames).toBe(60);

    // Create studio document and scene
    const doc = createInitialStudioDocument('Bolt & Miso: Midnight Dumpling Heist');
    const created = executeMcpTool(doc, 'create_scene', { title: 'Rooftop Chase', location: 'Midnight Rooftop' });
    expect(created.ok).toBe(true);
    const sceneId = created.document.scenes[created.document.scenes.length - 1].id;

    // Ingest in 2 batches (48 + 12) via MCP
    const ingested = await ingestFrameSequenceViaMcp(created.document, sceneId, frames, {
      batchSize: 48,
      expectedWidth: width,
      expectedHeight: height,
    });
    expect(ingested.totalBatches).toBe(2);
    expect(ingested.importedFrames).toBe(60);
    expect(ingested.batchResults.every(r => r.ok)).toBe(true);
    const scene = ingested.document.scenes.find(s => s.id === sceneId)!;
    expect(scene.frameSequence).toHaveLength(60);

    // Re-import single frame replacement without duplicating
    const replaced = await ingestFrameSequenceViaMcp(ingested.document, sceneId, [frames[10]], {
      batchSize: 48,
      expectedWidth: width,
      expectedHeight: height,
    });
    expect(replaced.replacedFrames).toBe(1);
    const sceneAfterReplace = replaced.document.scenes.find(s => s.id === sceneId)!;
    expect(sceneAfterReplace.frameSequence).toHaveLength(60);
  });

  it('supports interrupted batch recovery with resumeFromFrame', async () => {
    const resumed = await renderBinaryFrameSequence({
      width: 16,
      height: 16,
      fps: 24,
      totalFrames: 10,
      resumeFromFrame: 6,
      renderPixels: rasterizeProofFrame,
    });
    expect(resumed).toHaveLength(4);
    expect(resumed[0].frameNumber).toBe(6);
    expect(resumed[3].frameNumber).toBe(9);
  });

  it('detects blank frames and invalid PNG binaries during visual QA', async () => {
    const frames = await renderBinaryFrameSequence({
      width: 16,
      height: 16,
      fps: 24,
      totalFrames: 2,
      retainRgba: true,
      renderPixels: (frameNumber, _t, w, h) => {
        const buf = new Uint8ClampedArray(w * h * 4);
        if (frameNumber === 1) buf.fill(200);
        return buf;
      },
    });
    const qa = inspectRenderedSequence(frames, { expectedWidth: 16, expectedHeight: 16, fps: 24 });
    expect(qa.passed).toBe(false);
    expect(qa.defects.some(d => d.code === 'BLANK_FRAME' && d.frameNumber === 0)).toBe(true);
  });
});
