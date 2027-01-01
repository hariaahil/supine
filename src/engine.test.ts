import { describe, expect, it } from 'vitest';
import { clipAt, isStudioProject, makeProjectSnapshot } from './engine';
import { initialProject } from './project';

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
});
