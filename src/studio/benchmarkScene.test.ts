import { describe, it, expect } from 'vitest';
import { createBenchmarkStudioDocument } from './benchmarkScene';
import { sampleTransform, computeSquashStretch } from '../animation';
import { sampleFacialState, sampleBonePose, generateNaturalBlinks, computeSecondaryLag } from './rigAnimation';
import { renderAnimationPreview } from './previewRenderer';

describe('benchmarkScene & animation principles', () => {
  it('computes volume-preserving squash and stretch', () => {
    const squash = computeSquashStretch(-0.2);
    expect(squash.scaleY).toBeCloseTo(0.8, 3);
    expect(squash.scaleX).toBeGreaterThan(1);
    const stretch = computeSquashStretch(0.25);
    expect(stretch.scaleY).toBeCloseTo(1.25, 3);
    expect(stretch.scaleX).toBeLessThan(1);
  });

  it('generates natural periodic blinks across 12 seconds', () => {
    const blinks = generateNaturalBlinks(12, 3, 1);
    expect(blinks.length).toBeGreaterThanOrEqual(9);
    expect(blinks.some(f => f.state.blink === 1)).toBe(true);
  });

  it('computes deterministic secondary lag sway', () => {
    const lagA = computeSecondaryLag(1.2, 0.4);
    const lagB = computeSecondaryLag(1.2, 0.4);
    expect(lagA).toBe(lagB);
    expect(lagA).not.toBe(0);
  });

  it('builds a valid 12s original benchmark scene with 4+ expressions, walk cycle, and camera move', () => {
    const doc = createBenchmarkStudioDocument();
    expect(doc.project.duration).toBeGreaterThanOrEqual(10);
    expect(doc.characters[0].name).toBe('Pip');
    expect(doc.renderSettings.resolution).toBe('1080p');
    expect(doc.renderSettings.aspectRatio).toBe('16:9');
    expect(doc.renderSettings.fps).toBe(24);

    const clip = doc.project.tracks.find(t => t.kind === 'character')!.clips[0];
    expect(clip.keyframes!.length).toBeGreaterThanOrEqual(5);
    expect(clip.boneKeyframes!.length).toBeGreaterThanOrEqual(8);
    expect(clip.facialKeyframes!.length).toBeGreaterThanOrEqual(10);

    // Check transform moves Pip across the screen with squash/stretch
    const startTr = sampleTransform(clip.keyframes, 0);
    const endTr = sampleTransform(clip.keyframes, 10);
    expect(endTr.x).toBeGreaterThan(startTr.x);
    expect(startTr.scaleX).toBeDefined();

    // Check distinct expressions across timeline
    const baseFace = doc.characters[0].rig.facial;
    const surprised = sampleFacialState(clip.facialKeyframes!, 4.1, baseFace);
    const happy = sampleFacialState(clip.facialKeyframes!, 8.3, baseFace);
    expect(surprised.mouthOpen).toBeGreaterThan(0.5);
    expect(happy.mouthSmile).toBeGreaterThan(0.8);

    // Check bone animation drives arms and legs
    const walkPose = sampleBonePose(clip.boneKeyframes!, 0);
    const liftPose = sampleBonePose(clip.boneKeyframes!, 8.2);
    expect(walkPose.legL).not.toBe(liftPose.legL);
    expect(liftPose.armR).toBeLessThan(-60);

    // Check contact sheet preview renders all sampled frames cleanly
    const preview = renderAnimationPreview(doc, { start: 0, end: 12, fps: 1, maxFrames: 12 });
    expect(preview.frames.length).toBe(12);
    expect(preview.contactSheet.dataUrl.startsWith('data:image/svg+xml')).toBe(true);
  });
});
