import { describe, expect, it } from 'vitest';
import { createInitialStudioDocument, executeMcpTool } from './mcpRegistry';
import { getPreviewCharacterBaseX, getPreviewCharacterX, getPreviewPropTop, renderAnimationPreview } from './previewRenderer';

describe('real animation frame preview renderer', () => {
  it('returns every requested frame as SVG plus a complete contact sheet', () => {
    let doc = createInitialStudioDocument('Preview renderer test');
    const character = executeMcpTool(doc, 'create_character', { id: 'char-preview', name: 'Preview Hero' });
    if (!character.ok) throw new Error(character.error);
    doc = character.document;
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-preview', title: 'Garden', location: 'Garden' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const assigned = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-preview', characterId: 'char-preview' });
    if (!assigned.ok) throw new Error(assigned.error);
    doc = assigned.document;
    const motion = executeMcpTool(doc, 'create_animation_sequence', { name: 'Preview Hero', start: 0, duration: 3, preset: 'walk' });
    if (!motion.ok) throw new Error(motion.error);
    doc = motion.document;

    const preview = renderAnimationPreview(doc, { start: 0, end: 2, fps: 1 });
    expect(preview.frames).toHaveLength(3);
    expect(preview.frames.map(frame => frame.time)).toEqual([0, 1, 2]);
    expect(preview.frames.every(frame => frame.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'))).toBe(true);
    expect(decodeURIComponent(preview.frames[0].dataUrl.split(',')[1])).toContain('<svg');
    expect(decodeURIComponent(preview.frames[0].dataUrl.split(',')[1])).not.toContain('Speaking');
    expect(preview.contactSheet.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(preview.contactSheet.dataUrl.split(',')[1])).toContain('<image');
    expect(preview.sceneIds).toContain('scene-preview');
    expect(preview.characterIds).toContain('char-preview');
  });


  it('applies camera movement to imported full-frame backgrounds, not only foreground props', () => {
    let doc = createInitialStudioDocument('Camera full-frame test');
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-camera-frame', title: 'Moving train', location: 'Countryside' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const shot = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-camera-frame', title: 'Train passes', start: 0, duration: 5 });
    if (!shot.ok) throw new Error(shot.error);
    doc = shot.document;
    const asset = executeMcpTool(doc, 'reconstruct_frame', {
      sceneId: 'scene-camera-frame',
      blueprint: { width: 960, height: 540, layers: [{ name: 'Complete frame', depth: 1, elements: [{ type: 'rect', width: 960, height: 540, fill: '#123456' }] }] },
    });
    if (!asset.ok) throw new Error(asset.error);
    doc = asset.document;
    const attached = executeMcpTool(doc, 'add_background', { sceneId: 'scene-camera-frame', assetId: String((asset.data as { assetId: string }).assetId) });
    if (!attached.ok) throw new Error(attached.error);
    doc = attached.document;
    const camera = executeMcpTool(doc, 'set_camera_movement', { sceneId: 'scene-camera-frame', shotId: (shot.data as { id: string }).id, time: 5, x: 0.2, zoom: 1.5 });
    if (!camera.ok) throw new Error(camera.error);
    doc = camera.document;

    const preview = renderAnimationPreview(doc, { start: 0, end: 5, fps: 1, maxFrames: 6 });
    const first = decodeURIComponent(preview.frames[0].dataUrl.split(',')[1]);
    const last = decodeURIComponent(preview.frames[4].dataUrl.split(',')[1]);
    expect(first).toContain('translate(480 243) rotate(0) scale(1.35)');
    expect(last).toContain('translate(633.6 264.6) rotate(0) scale(1.47)');
    expect(last).toContain('<image href=');
  });

  it('renders ordered full-frame sequence assets at their scene-local timestamps', () => {
    let doc = createInitialStudioDocument('Full frame sequence test');
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-frame-sequence', title: 'Train frames', location: 'Countryside' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const shot = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-frame-sequence', title: 'Train crossing', start: 0, duration: 5 });
    if (!shot.ok) throw new Error(shot.error);
    doc = shot.document;
    const first = executeMcpTool(doc, 'reconstruct_frame', { sceneId: 'scene-frame-sequence', blueprint: { width: 960, height: 540, layers: [{ name: 'Frame 1', elements: [{ type: 'rect', width: 960, height: 540, fill: '#112233' }] }] } });
    if (!first.ok) throw new Error(first.error);
    doc = first.document;
    const second = executeMcpTool(doc, 'reconstruct_frame', { sceneId: 'scene-frame-sequence', blueprint: { width: 960, height: 540, layers: [{ name: 'Frame 2', elements: [{ type: 'rect', width: 960, height: 540, fill: '#334455' }] }] } });
    if (!second.ok) throw new Error(second.error);
    doc = second.document;
    const firstId = String((first.data as { assetId: string }).assetId);
    const secondId = String((second.data as { assetId: string }).assetId);
    const sequence = executeMcpTool(doc, 'set_frame_sequence', { sceneId: 'scene-frame-sequence', frames: [{ time: 0, assetId: firstId }, { time: 2, assetId: secondId }] });
    if (!sequence.ok) throw new Error(sequence.error);
    doc = sequence.document;
    const preview = renderAnimationPreview(doc, { start: 0, end: 3, fps: 1, maxFrames: 4 });
    expect(decodeURIComponent(preview.frames[0].dataUrl.split(',')[1])).toContain('%23112233');
    expect(decodeURIComponent(preview.frames[2].dataUrl.split(',')[1])).toContain('%23334455');
    expect(decodeURIComponent(preview.frames[3].dataUrl.split(',')[1])).toContain('%23334455');
  });

  it('does not composite editable actors or props over complete imported frames', () => {
    let doc = createInitialStudioDocument('Full-frame compositing test');
    const character = executeMcpTool(doc, 'create_character', { id: 'char-full-frame', name: 'Akbar' });
    if (!character.ok) throw new Error(character.error);
    doc = character.document;
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-full-frame', title: 'Palace courtyard', location: 'Agra' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const assigned = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-full-frame', characterId: 'char-full-frame' });
    if (!assigned.ok) throw new Error(assigned.error);
    doc = assigned.document;
    const prop = executeMcpTool(doc, 'add_prop', { sceneId: 'scene-full-frame', name: 'Decorative vase', x: 0.1, y: 0.1 });
    if (!prop.ok) throw new Error(prop.error);
    doc = prop.document;
    const frame = executeMcpTool(doc, 'reconstruct_frame', {
      sceneId: 'scene-full-frame',
      blueprint: { width: 960, height: 540, layers: [{ name: 'Complete cinematic frame', elements: [{ type: 'rect', width: 960, height: 540, fill: '#112233' }] }] },
    });
    if (!frame.ok) throw new Error(frame.error);
    doc = frame.document;
    const sequence = executeMcpTool(doc, 'set_frame_sequence', {
      sceneId: 'scene-full-frame',
      frames: [
        { time: 0, assetId: String((frame.data as { assetId: string }).assetId) },
        { time: 1, assetId: String((frame.data as { assetId: string }).assetId) },
      ],
    });
    if (!sequence.ok) throw new Error(sequence.error);
    doc = sequence.document;

    const svg = decodeURIComponent(renderAnimationPreview(doc, { time: 0 }).frames[0].dataUrl.split(',')[1]);
    expect(svg).toContain('%23112233');
    expect(svg).not.toContain('#c7a45d');
    expect(svg).not.toContain('char-full-frame');
    expect((svg.match(/<image href=/g) ?? []).length).toBe(1);
  });

  it('uses centered prop anchors and non-overlapping staging for three actors', () => {
    expect(getPreviewPropTop(400, 200)).toBe(300);
    expect([0, 1, 2].map(index => getPreviewCharacterBaseX(index, 3))).toEqual([0.2, 0.5, 0.8]);
    expect([0, 1].map(index => getPreviewCharacterBaseX(index, 2))).toEqual([0.34, 0.66]);
  });

  it('clamps preview actor centers inside the frame safe area', () => {
    expect(getPreviewCharacterX(0.2, -0.09, 960)).toBe(170.4);
    expect(getPreviewCharacterX(0.8, 0.09, 960)).toBe(789.6);
  });

  it('keeps single-time preview backwards compatible and bounds frame counts', () => {
    const doc = createInitialStudioDocument('Single frame preview');
    const one = renderAnimationPreview(doc, { time: 2 });
    expect(one.frames).toHaveLength(1);
    expect(one.frames[0].time).toBe(2);
    const many = renderAnimationPreview(doc, { start: 0, end: 60, fps: 12, maxFrames: 4 });
    expect(many.frames).toHaveLength(4);
    expect(many.fps).toBe(12);

    const fullRate = renderAnimationPreview(doc, { start: 0, end: 1, fps: 24, maxFrames: 24 });
    expect(fullRate.frames).toHaveLength(24);
    expect(fullRate.fps).toBe(24);
    expect(fullRate.frames[23].time).toBeCloseTo(23 / 24, 4);
    const fiveSeconds = renderAnimationPreview(doc, { start: 0, end: 5, fps: 24, maxFrames: 120 });
    expect(fiveSeconds.frames).toHaveLength(120);
    expect(fiveSeconds.frames[119].time).toBeCloseTo(119 / 24, 4);
  });
});
