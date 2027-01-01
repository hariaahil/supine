import { describe, expect, it } from 'vitest';
import { clipAt, isStudioProject, makeProjectSnapshot } from './engine';
import { initialProject } from './project';
import { createMotionPresetKeyframes, sampleTransform, upsertKeyframe } from './animation';

describe('studio project utilities', () => {
  it('accepts the bundled starter project', () => {
    expect(isStudioProject(initialProject)).toBe(true);
  });

  it('rejects malformed tracks and invalid clip timings', () => {
    expect(isStudioProject({ ...initialProject, tracks: [{ id: 'bad', name: 'Bad', kind: 'video', clips: [{ id: 'c', name: 'x', start: -1, duration: 0, color: 'red' }] }] })).toBe(false);
    expect(isStudioProject({ ...initialProject, duration: Number.NaN })).toBe(false);
  });

  it('validates project export envelopes', () => {
    const envelope = JSON.parse(makeProjectSnapshot(initialProject, { image1: 'data:image/png;base64,AA==' }));
    expect(isStudioProject(envelope)).toBe(true);
    expect(envelope.assets.image1).toContain('data:image/png');
  });

  it('finds a clip at its start and excludes its end boundary', () => {
    expect(clipAt(initialProject, 12)?.id).toBe('scene-02');
    expect(clipAt(initialProject, 28)?.id).toBe('scene-03');
    expect(clipAt(initialProject, 60)).toBeUndefined();
  });

  it('interpolates character transforms between keyframes', () => {
    const value = sampleTransform([
      { id: 'a', time: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      { id: 'b', time: 2, x: 1, y: -1, scale: 2, rotation: 90, opacity: 0.5 },
    ], 1);
    expect(value).toEqual({ x: 0.5, y: -0.5, scale: 1.5, rotation: 45, opacity: 0.75 });
  });

  it('replaces a keyframe at the same time instead of duplicating it', () => {
    const first = { id: 'a', time: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const next = { ...first, id: 'b', x: 0.5 };
    expect(upsertKeyframe([first], next)).toEqual([next]);
  });

  it('creates deterministic keyframes for motion presets', () => {
    const walk = createMotionPresetKeyframes(10, 'walk');
    expect(walk).toHaveLength(5);
    expect(walk[0].time).toBe(0);
    expect(walk[4].time).toBe(10);
    expect(walk[0].x).toBe(-0.2);
    expect(walk[4].x).toBe(0.2);
    expect(createMotionPresetKeyframes(0, 'idle').every(frame => frame.time <= 0.1)).toBe(true);
  });

  it('rejects keyframes outside the clip duration', () => {
    const clip = { ...initialProject.tracks[1].clips[0], keyframes: [{ id: 'k', time: 50, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }] };
    const project = { ...initialProject, tracks: initialProject.tracks.map((track, index) => index === 1 ? { ...track, clips: [clip] } : track) };
    expect(isStudioProject(project)).toBe(false);
  });

  it('rejects duplicate track and clip identifiers', () => {
    const duplicateTrack = { ...initialProject, tracks: [...initialProject.tracks, { ...initialProject.tracks[0] }] };
    const duplicateClip = { ...initialProject, tracks: initialProject.tracks.map((track, index) => index === 1 ? { ...track, clips: [...track.clips, { ...initialProject.tracks[0].clips[0] }] } : track) };
    expect(isStudioProject(duplicateTrack)).toBe(false);
    expect(isStudioProject(duplicateClip)).toBe(false);
  });
});
