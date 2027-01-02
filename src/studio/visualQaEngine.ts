/**
 * Frame-by-frame visual QA engine for FrameForge Studio.
 *
 * Inspects actual RGBA pixel buffers and PNG binary metadata for every rendered
 * frame to detect missing/blank frames, flicker, sudden jumps, resolution
 * mismatches, and continuity defects by exact frame number and timestamp.
 */

import { inspectPngBinary, type BinaryRenderedFrame } from './binaryFrameRenderer';

export type QaDefectSeverity = 'error' | 'warning';

export interface FrameQaDefect {
  frameNumber: number;
  time: number;
  severity: QaDefectSeverity;
  code:
    | 'INVALID_PNG'
    | 'DIMENSION_MISMATCH'
    | 'BLANK_FRAME'
    | 'LOW_CONTRAST'
    | 'FLICKER_SPIKE'
    | 'TIMESTAMP_GAP'
    | 'DUPLICATE_TIMESTAMP';
  message: string;
}

export interface VisualQaReport {
  totalFrames: number;
  fps: number;
  expectedWidth: number;
  expectedHeight: number;
  passed: boolean;
  errorCount: number;
  warningCount: number;
  defects: FrameQaDefect[];
  frameStats: Array<{
    frameNumber: number;
    time: number;
    meanLuminance: number;
    deltaFromPrev: number;
    byteLength: number;
  }>;
}

function computeMeanLuminance(rgba: Uint8ClampedArray): number {
  let sum = 0;
  const pixelCount = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) {
    sum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  }
  return pixelCount > 0 ? sum / pixelCount : 0;
}

function computeMeanAbsDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diff = 0;
  for (let i = 0; i < len; i += 4) {
    diff += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  }
  return diff / (len / 4 * 3);
}

/**
 * Runs pixel-level and binary-level QA inspection across every frame in a sequence.
 */
export function inspectRenderedSequence(
  frames: BinaryRenderedFrame[],
  options: {
    expectedWidth: number;
    expectedHeight: number;
    fps?: number;
    maxLuminanceDelta?: number;
  },
): VisualQaReport {
  const fps = options.fps ?? 24;
  const maxDelta = options.maxLuminanceDelta ?? 48;
  const expectedStep = 1 / fps;
  const defects: FrameQaDefect[] = [];
  const frameStats: VisualQaReport['frameStats'] = [];

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    const header = inspectPngBinary(frame.bytes);
    if (!header.valid) {
      defects.push({
        frameNumber: frame.frameNumber,
        time: frame.time,
        severity: 'error',
        code: 'INVALID_PNG',
        message: header.error ?? 'Invalid PNG binary.',
      });
    } else if (header.width !== options.expectedWidth || header.height !== options.expectedHeight) {
      defects.push({
        frameNumber: frame.frameNumber,
        time: frame.time,
        severity: 'error',
        code: 'DIMENSION_MISMATCH',
        message: `Expected ${options.expectedWidth}x${options.expectedHeight}, got ${header.width}x${header.height}.`,
      });
    }

    if (i > 0) {
      const dt = frame.time - frames[i - 1].time;
      if (dt <= 0) {
        defects.push({
          frameNumber: frame.frameNumber,
          time: frame.time,
          severity: 'error',
          code: 'DUPLICATE_TIMESTAMP',
          message: `Frame timestamp ${frame.time} is not strictly greater than previous ${frames[i - 1].time}.`,
        });
      } else if (dt > expectedStep * 1.5) {
        defects.push({
          frameNumber: frame.frameNumber,
          time: frame.time,
          severity: 'warning',
          code: 'TIMESTAMP_GAP',
          message: `Gap of ${dt.toFixed(4)}s exceeds expected frame interval ${expectedStep.toFixed(4)}s.`,
        });
      }
    }

    let meanLuminance = 0;
    let deltaFromPrev = 0;
    if (frame.rgba) {
      meanLuminance = computeMeanLuminance(frame.rgba);
      if (meanLuminance < 1) {
        defects.push({
          frameNumber: frame.frameNumber,
          time: frame.time,
          severity: 'error',
          code: 'BLANK_FRAME',
          message: 'Rendered pixel buffer is completely dark/blank.',
        });
      }
      const prevRgba = i > 0 ? frames[i - 1].rgba : undefined;
      if (prevRgba) {
        deltaFromPrev = computeMeanAbsDiff(frame.rgba, prevRgba);
        if (deltaFromPrev > maxDelta) {
          defects.push({
            frameNumber: frame.frameNumber,
            time: frame.time,
            severity: 'warning',
            code: 'FLICKER_SPIKE',
            message: `Mean pixel delta ${deltaFromPrev.toFixed(1)} exceeds threshold ${maxDelta}.`,
          });
        }
      }
    }

    frameStats.push({
      frameNumber: frame.frameNumber,
      time: frame.time,
      meanLuminance: Number(meanLuminance.toFixed(2)),
      deltaFromPrev: Number(deltaFromPrev.toFixed(2)),
      byteLength: frame.byteLength,
    });
  }

  const errorCount = defects.filter(d => d.severity === 'error').length;
  const warningCount = defects.filter(d => d.severity === 'warning').length;
  return {
    totalFrames: frames.length,
    fps,
    expectedWidth: options.expectedWidth,
    expectedHeight: options.expectedHeight,
    passed: errorCount === 0,
    errorCount,
    warningCount,
    defects,
    frameStats,
  };
}
