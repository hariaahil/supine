import { describe, expect, it } from 'vitest';
import { createInitialStudioDocument } from './mcpRegistry';
import { createScene, createShot } from './sceneEngine';
import { getCharacterBaseX, getCharacterX, getPreviewDimensions, getPropRenderSize, getRenderDimensions, getScenePalette, getSceneFrameAssetId, resolveSceneAtTime } from './renderEngine';

describe('scene-aware render timeline', () => {
  it('maps configured output resolutions and aspect ratios correctly', () => {
    expect(getRenderDimensions({ resolution: '1080p', aspectRatio: '9:16' })).toEqual({ width: 1080, height: 1920 });
    expect(getRenderDimensions({ resolution: '1080p', aspectRatio: '16:9' })).toEqual({ width: 1920, height: 1080 });
    expect(getRenderDimensions({ resolution: '4k', aspectRatio: '1:1' })).toEqual({ width: 2160, height: 2160 });
    expect(getPreviewDimensions({ aspectRatio: '16:9' })).toEqual({ width: 960, height: 540 });
  });
  it('scales generated prop artwork consistently with its scene transform', () => {
    expect(getPropRenderSize(1, 540)).toBeCloseTo(151.2);
    expect(getPropRenderSize(2.4, 540)).toBeCloseTo(362.88);
    expect(getPropRenderSize(10, 540)).toBeCloseTo(604.8);
  });
  it('selects the correct full-frame asset at each scene-local timestamp', () => {
    const scene = createScene({ id: 'scene-frames', title: 'Frame sequence', location: 'Countryside' });
    scene.backgroundAssetId = 'fallback-background';
    scene.frameSequence = [
      { time: 0, assetId: 'frame-000' },
      { time: 1 / 24, assetId: 'frame-001' },
      { time: 2 / 24, assetId: 'frame-002' },
      { time: 1, assetId: 'frame-024' },
    ];
    expect(getSceneFrameAssetId(scene, 0)).toBe('frame-000');
    expect(getSceneFrameAssetId(scene, 0.05)).toBe('frame-001');
    expect(getSceneFrameAssetId(scene, 0.1)).toBe('frame-002');
    expect(getSceneFrameAssetId(scene, 1.2)).toBe('frame-024');
    expect(getSceneFrameAssetId(undefined, 1)).toBeUndefined();
    const legacy = createScene({ id: 'legacy', title: 'Legacy', location: 'Street' });
    legacy.backgroundAssetId = 'legacy-bg';
    expect(getSceneFrameAssetId(legacy, 2)).toBe('legacy-bg');
  });
  it('keeps three actors evenly spaced and inside safe frame margins', () => {
    expect([0, 1, 2].map(index => getCharacterBaseX(index, 3))).toEqual([0.2, 0.5, 0.8]);
    expect(getCharacterX(0.2, -0.09, 960)).toBe(170.4);
    expect(getCharacterX(0.8, 0.09, 960)).toBe(789.6);
  });
  it('falls back safely for legacy environment labels', () => {
    expect(getScenePalette('morning')).toEqual(getScenePalette('day'));
    expect(getScenePalette('unknown')).toEqual(getScenePalette('day'));
  });
  it('resolves scene-local shot times after a scene starts later in the movie', () => {
    const doc = createInitialStudioDocument('Timeline test');
    const scene = createScene({ id: 'scene-two', title: 'Second scene', location: 'Garden' });
    scene.shots.push(createShot({ id: 'shot-two-a', sceneId: scene.id, title: 'Opening', start: 0, duration: 3 }));
    scene.shots.push(createShot({ id: 'shot-two-b', sceneId: scene.id, title: 'Close-up', start: 3, duration: 2, shotType: 'close-up' }));
    doc.scenes.push(scene);
    doc.project.duration = 20;
    doc.project.tracks.find(track => track.kind === 'video')!.clips.push({
      id: scene.id, name: scene.title, start: 8, duration: 5, color: '#3978aa',
    });

    const atNine = resolveSceneAtTime(doc.project, doc, 9);
    const atTwelve = resolveSceneAtTime(doc.project, doc, 12);

    expect(atNine.scene?.id).toBe(scene.id);
    expect(atNine.localTime).toBe(1);
    expect(atNine.activeShot?.id).toBe('shot-two-a');
    expect(atTwelve.localTime).toBe(4);
    expect(atTwelve.activeShot?.id).toBe('shot-two-b');
  });

  it('chooses the latest-starting scene when timeline clips overlap', () => {
    const doc = createInitialStudioDocument('Overlap test');
    const first = createScene({ id: 'first', title: 'First', location: 'Street' });
    const second = createScene({ id: 'second', title: 'Second', location: 'Home' });
    doc.scenes.push(first, second);
    doc.project.duration = 20;
    const track = doc.project.tracks.find(item => item.kind === 'video')!;
    track.clips.push(
      { id: first.id, name: first.title, start: 0, duration: 12, color: '#3978aa' },
      { id: second.id, name: second.title, start: 8, duration: 8, color: '#3978aa' },
    );

    expect(resolveSceneAtTime(doc.project, doc, 9).scene?.id).toBe(second.id);
    expect(resolveSceneAtTime(doc.project, doc, 7).scene?.id).toBe(first.id);
  });
});
