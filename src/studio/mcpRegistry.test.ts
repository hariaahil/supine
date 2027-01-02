import { describe, expect, it } from 'vitest';
import { createInitialStudioDocument, executeMcpTool, normalizeStudioDocument } from './mcpRegistry';

describe('legacy Studio document normalization', () => {
  it('backfills referenced voice profiles and assigns scene cast and dialogue to shots', () => {
    let doc = createInitialStudioDocument('Legacy test');
    const character = executeMcpTool(doc, 'create_character', { id: 'char-milo', name: 'Milo' });
    if (!character.ok) throw new Error(character.error);
    doc = character.document;
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-legacy', title: 'Arrival', location: 'Station' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const assigned = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-legacy', characterId: 'char-milo' });
    if (!assigned.ok) throw new Error(assigned.error);
    doc = assigned.document;
    const shot = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-legacy', title: 'Milo arrives', start: 0, duration: 8 });
    if (!shot.ok) throw new Error(shot.error);
    doc = shot.document;
    const dialogue = executeMcpTool(doc, 'add_dialogue', { characterId: 'char-milo', text: 'Hello!', start: 1, duration: 2 });
    if (!dialogue.ok) throw new Error(dialogue.error);
    doc = dialogue.document;
    doc.voiceProfiles = [];
    doc.scenes[0].shots[0].characterIds = [];
    doc.scenes[0].shots[0].dialogueIds = [];

    const normalized = normalizeStudioDocument(doc);
    expect(normalized.voiceProfiles.some(profile => profile.id === 'voice-narrator')).toBe(true);
    expect(normalized.scenes[0].shots[0].characterIds).toContain('char-milo');
    expect(normalized.scenes[0].shots[0].dialogueIds).toContain((dialogue.data as { id: string }).id);
  });
});

describe('MCP-to-editor timeline synchronization', () => {
  it('creates a Scenes timeline clip when an MCP scene is created', () => {
    const result = executeMcpTool(createInitialStudioDocument('Sync test'), 'create_scene', {
      title: 'Station arrival',
      location: 'Countryside station',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scene = result.data as { id: string; title: string };
    const sceneTrack = result.document.project.tracks.find(track => track.kind === 'video');
    expect(sceneTrack?.clips).toHaveLength(1);
    expect(sceneTrack?.clips[0]).toMatchObject({
      id: scene.id,
      name: scene.title,
      start: 0,
      duration: 8,
    });
  });

  it('extends the scene timeline clip when a shot is added', () => {
    let doc = createInitialStudioDocument('Sync test');
    const created = executeMcpTool(doc, 'create_scene', { title: 'Station arrival', location: 'Station' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;

    const sceneId = doc.scenes[0].id;
    const result = executeMcpTool(doc, 'create_shot', {
      sceneId,
      title: 'Train enters frame',
      start: 2,
      duration: 8,
      shotType: 'wide',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sceneClip = result.document.project.tracks.find(track => track.kind === 'video')?.clips.find(clip => clip.id === sceneId);
    expect(sceneClip?.duration).toBe(10);
    expect(result.document.scenes[0].shots).toHaveLength(1);
  });

  it('creates a character timeline clip when a character is added to a scene', () => {
    let doc = createInitialStudioDocument('Sync test');
    const characterResult = executeMcpTool(doc, 'create_character', { id: 'char-milo', name: 'Milo' });
    if (!characterResult.ok) throw new Error(characterResult.error);
    doc = characterResult.document;
    const sceneResult = executeMcpTool(doc, 'create_scene', { title: 'Platform', location: 'Station' });
    if (!sceneResult.ok) throw new Error(sceneResult.error);
    doc = sceneResult.document;

    const result = executeMcpTool(doc, 'add_character_to_scene', {
      sceneId: doc.scenes[0].id,
      characterId: 'char-milo',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const characterTrack = result.document.project.tracks.find(track => track.kind === 'character');
    expect(characterTrack?.clips).toHaveLength(1);
    expect(characterTrack?.clips[0]).toMatchObject({
      id: `scene-character-${doc.scenes[0].id}-char-milo`,
      name: 'Milo',
      start: 0,
      duration: 8,
    });
  });

  it('creates a Dialogue timeline clip with the same timing as the dialogue record', () => {
    let doc = createInitialStudioDocument('Sync test');
    const characterResult = executeMcpTool(doc, 'create_character', { id: 'char-milo', name: 'Milo' });
    if (!characterResult.ok) throw new Error(characterResult.error);
    doc = characterResult.document;

    const result = executeMcpTool(doc, 'add_dialogue', {
      characterId: 'char-milo',
      text: 'All aboard!',
      start: 1,
      duration: 3,
      emotion: 'happy',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const line = result.data as { id: string };
    const dialogueTrack = result.document.project.tracks.find(track => track.kind === 'voice');
    expect(dialogueTrack?.clips).toHaveLength(1);
    expect(dialogueTrack?.clips[0]).toMatchObject({
      id: line.id,
      name: 'Milo: All aboard!',
      start: 1,
      duration: 3,
      color: '#ad7a3d',
    });
  });

  it('updates the timeline scene label when the scene is renamed', () => {
    let doc = createInitialStudioDocument('Sync test');
    const created = executeMcpTool(doc, 'create_scene', { title: 'Old title', location: 'Station' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;

    const result = executeMcpTool(doc, 'update_scene', { sceneId: doc.scenes[0].id, title: 'New title' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.project.tracks.find(track => track.kind === 'video')?.clips[0].name).toBe('New title');
  });
});

import { createRigMotionKeyframes } from './rigAnimation';

describe('MCP rig animation tools', () => {
  it('adds editable bone and facial keyframes and samples them', () => {
    let doc=createInitialStudioDocument('Rig tool test');
    const created=executeMcpTool(doc,'create_animation_sequence',{name:'Walk',start:0,duration:4,preset:'walk'});
    if(!created.ok) throw new Error(created.error);
    doc=created.document;
    const clip=doc.project.tracks.find(t=>t.kind==='character')!.clips[0];
    expect(clip.boneKeyframes?.length).toBeGreaterThan(0);
    const bone=executeMcpTool(doc,'set_bone_keyframe',{clipId:clip.id,time:1,boneId:'handR',angle:35});
    expect(bone.ok).toBe(true);
    if(!bone.ok) return;
    const face=executeMcpTool(bone.document,'set_facial_keyframe',{clipId:clip.id,time:1,mouthOpen:.8,viseme:'A'});
    expect(face.ok).toBe(true);
    if(!face.ok) return;
    const sampled=executeMcpTool(face.document,'sample_character_animation',{clipId:clip.id,time:1});
    expect(sampled.ok).toBe(true);
    if(sampled.ok) expect((sampled.data as {bones:Record<string,number>}).bones.handR).toBeCloseTo(35);
  });
  it('generates rig tracks when applying a rig-aware motion preset', () => {
    const doc=createInitialStudioDocument('Rig preset test');
    const result=executeMcpTool(doc,'create_animation_sequence',{name:'Wave',start:0,duration:3,preset:'wave'});
    expect(result.ok).toBe(true);
    if(result.ok) expect(result.document.project.tracks.find(t=>t.kind==='character')?.clips[0].boneKeyframes?.length).toBeGreaterThan(0);
    expect(createRigMotionKeyframes(3,'wave').bones.length).toBeGreaterThan(0);
  });
});

describe('MCP scene repair and frame-directed editing', () => {
  it('reuses an existing timeline placeholder when creating its missing scene record', () => {
    const doc = createInitialStudioDocument('Repair test');
    const track = doc.project.tracks.find(item => item.kind === 'video')!;
    track.clips.push({ id: 'scene-placeholder', name: 'New scene', start: 2, duration: 8, color: '#3978aa' });

    const result = executeMcpTool(doc, 'create_scene', {
      id: 'scene-placeholder', title: 'The Winter Challenge', location: 'Frozen lake outside a Mughal palace',
      setting: 'exterior', timeOfDay: 'night',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.project.tracks.find(item => item.kind === 'video')?.clips).toHaveLength(1);
    expect(result.document.project.tracks.find(item => item.kind === 'video')?.clips[0]).toMatchObject({
      id: 'scene-placeholder', start: 2, duration: 8, name: 'The Winter Challenge',
    });
    expect(result.document.scenes[0].location).toContain('Frozen lake');
  });

  it('updates scene location and setting without disturbing its timeline timing', () => {
    let doc = createInitialStudioDocument('Repair test');
    const created = executeMcpTool(doc, 'create_scene', { title: 'Old', location: 'Park' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;
    const sceneId = doc.scenes[0].id;
    const result = executeMcpTool(doc, 'update_scene', {
      sceneId, title: 'Palace courtyard', location: 'Agra Mughal palace courtyard',
      setting: 'exterior', timeOfDay: 'dawn',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.scenes[0]).toMatchObject({
      title: 'Palace courtyard', location: 'Agra Mughal palace courtyard',
      setting: 'exterior', timeOfDay: 'dawn',
    });
    expect(result.document.project.tracks.find(item => item.kind === 'video')?.clips[0]).toMatchObject({ start: 0, duration: 8 });
  });

  it('removes an unwanted character and only its scene-specific clip', () => {
    let doc = createInitialStudioDocument('Repair test');
    const character = executeMcpTool(doc, 'create_character', { id: 'char-old', name: 'Old test character' });
    if (!character.ok) throw new Error(character.error);
    doc = character.document;
    const created = executeMcpTool(doc, 'create_scene', { id: 'scene-old', title: 'Old scene', location: 'Park' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;
    const added = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-old', characterId: 'char-old' });
    if (!added.ok) throw new Error(added.error);
    doc = added.document;
    const result = executeMcpTool(doc, 'remove_character_from_scene', { sceneId: 'scene-old', characterId: 'char-old' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.scenes[0].characterIds).not.toContain('char-old');
    expect(result.document.project.tracks.find(item => item.kind === 'character')?.clips).toHaveLength(0);
  });

  it('deletes only the exact clip from the requested track', () => {
    const doc = createInitialStudioDocument('Repair test');
    const track = doc.project.tracks.find(item => item.kind === 'character')!;
    track.clips.push({ id: 'old-test-clip', name: 'Old test', start: 0, duration: 6, color: '#8058b8' });
    const result = executeMcpTool(doc, 'delete_timeline_clip', { trackKind: 'character', clipId: 'old-test-clip' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.document.project.tracks.find(item => item.kind === 'character')?.clips).toHaveLength(0);
  });

  it('updates shot titles and framing without replacing the shot', () => {
    let doc = createInitialStudioDocument('Repair test');
    const created = executeMcpTool(doc, 'create_scene', { id: 'scene-shot', title: 'Court', location: 'Palace' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;
    const shot = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-shot', title: 'Very long placeholder title', start: 0, duration: 8 });
    if (!shot.ok) throw new Error(shot.error);
    const shotId = (shot.data as { id: string }).id;
    const result = executeMcpTool(shot.document, 'update_shot', {
      sceneId: 'scene-shot', shotId, title: 'Royal Reward', shotType: 'wide',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.scenes[0].shots[0].title).toBe('Royal Reward');
    expect(result.document.scenes[0].shots[0].shotType).toBe('wide');
    expect(result.document.scenes[0].shots[0].cameraKeyframes[0].zoom).toBe(1);
  });
});


describe('MCP prop cleanup', () => {
  it('removes only the selected prop from a scene', () => {
    let doc = createInitialStudioDocument('Prop cleanup test');
    const created = executeMcpTool(doc, 'create_scene', { id: 'scene-props', title: 'Court', location: 'Palace' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;
    const first = executeMcpTool(doc, 'add_prop', { sceneId: 'scene-props', name: 'Old placeholder prop' });
    if (!first.ok) throw new Error(first.error);
    doc = first.document;
    const second = executeMcpTool(doc, 'add_prop', { sceneId: 'scene-props', name: 'Royal throne' });
    if (!second.ok) throw new Error(second.error);
    const result = executeMcpTool(second.document, 'remove_prop_from_scene', {
      sceneId: 'scene-props', propId: (first.data as { id: string }).id,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.document.scenes[0].props.map(prop => prop.name)).toEqual(['Royal throne']);
  });
});


describe('MCP timeline repositioning', () => {
  it('moves and resizes a clip only within project bounds', () => {
    const doc = createInitialStudioDocument('Timeline move test');
    doc.project.duration = 30;
    const track = doc.project.tracks.find(item => item.kind === 'video')!;
    track.clips.push({ id: 'scene-clip', name: 'Placeholder', start: 2, duration: 8, color: '#3978aa' });
    const moved = executeMcpTool(doc, 'update_timeline_clip', {
      trackKind: 'video', clipId: 'scene-clip', start: 0, duration: 10, name: 'Winter opening',
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.document.project.tracks.find(item => item.kind === 'video')?.clips[0]).toMatchObject({
      start: 0, duration: 10, name: 'Winter opening',
    });
    const rejected = executeMcpTool(moved.document, 'update_timeline_clip', {
      trackKind: 'video', clipId: 'scene-clip', start: 25, duration: 10,
    });
    expect(rejected.ok).toBe(false);
  });
});


describe('MCP whole-clip character staging', () => {
  it('offsets every transform keyframe without collapsing the motion', () => {
    let doc = createInitialStudioDocument('Character staging test');
    const character = executeMcpTool(doc, 'create_character', { id: 'char-stage', name: 'Stage character' });
    if (!character.ok) throw new Error(character.error);
    doc = character.document;
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-stage', title: 'Stage', location: 'Palace' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const added = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-stage', characterId: 'char-stage' });
    if (!added.ok) throw new Error(added.error);
    const clipId = 'scene-character-scene-stage-char-stage';
    const animated = executeMcpTool(added.document, 'animate_character', { clipId, preset: 'talk' });
    if (!animated.ok) throw new Error(animated.error);
    const original = animated.document.project.tracks.find(track => track.kind === 'character')!.clips[0].keyframes ?? [];
    expect(original.length).toBeGreaterThan(0);
    const result = executeMcpTool(animated.document, 'offset_character_clip', { clipId, xOffset: -0.16 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const clip = result.document.project.tracks.find(track => track.kind === 'character')!.clips[0];
    const keyframes = clip.keyframes ?? [];
    expect(keyframes).toHaveLength(original.length);
    expect(keyframes.map(keyframe => keyframe.x)).toEqual(original.map(keyframe => keyframe.x - 0.16));
    expect(keyframes.map(keyframe => keyframe.time)).toEqual(original.map(keyframe => keyframe.time));
  });
});


describe('MCP camera keyframe editing', () => {
  it('resets and upserts camera keys without duplicate timestamps', () => {
    let doc = createInitialStudioDocument('Camera cleanup test');
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-camera', title: 'Camera scene', location: 'Palace' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const created = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-camera', title: 'Camera shot', start: 0, duration: 4 });
    if (!created.ok) throw new Error(created.error);
    const shotId = (created.data as { id: string }).id;
    const first = executeMcpTool(created.document, 'set_camera_movement', { sceneId: 'scene-camera', shotId, time: 0, zoom: 1.4 });
    if (!first.ok) throw new Error(first.error);
    const second = executeMcpTool(first.document, 'set_camera_movement', { sceneId: 'scene-camera', shotId, time: 0, zoom: 1, reset: true });
    if (!second.ok) throw new Error(second.error);
    const third = executeMcpTool(second.document, 'set_camera_movement', { sceneId: 'scene-camera', shotId, time: 4, zoom: 1.05 });
    expect(third.ok).toBe(true);
    if (third.ok) {
      const keys = third.document.scenes[0].shots[0].cameraKeyframes;
      expect(keys).toHaveLength(2);
      expect(keys.map(key => key.time)).toEqual([0, 4]);
      expect(keys[0].zoom).toBe(1);
    }
    const invalid = executeMcpTool(third.document, 'set_camera_movement', { sceneId: 'scene-camera', shotId, time: 5, zoom: 1 });
    expect(invalid.ok).toBe(false);
  });
});


describe('MCP shot character cast', () => {
  it('updates shot cast using only characters assigned to the scene', () => {
    let doc = createInitialStudioDocument('Shot cast test');
    const scene = executeMcpTool(doc, 'create_scene', { id: 'scene-cast', title: 'Court', location: 'Palace' });
    if (!scene.ok) throw new Error(scene.error);
    doc = scene.document;
    const first = executeMcpTool(doc, 'create_character', { id: 'char-cast-a', name: 'Akbar' });
    if (!first.ok) throw new Error(first.error);
    doc = first.document;
    const second = executeMcpTool(doc, 'create_character', { id: 'char-cast-b', name: 'Birbal' });
    if (!second.ok) throw new Error(second.error);
    doc = second.document;
    const third = executeMcpTool(doc, 'create_character', { id: 'char-cast-c', name: 'Extra' });
    if (!third.ok) throw new Error(third.error);
    doc = third.document;
    for (const characterId of ['char-cast-a', 'char-cast-b']) {
      const assigned = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 'scene-cast', characterId });
      if (!assigned.ok) throw new Error(assigned.error);
      doc = assigned.document;
    }
    const created = executeMcpTool(doc, 'create_shot', { sceneId: 'scene-cast', title: 'Two shot', start: 0, duration: 4 });
    if (!created.ok) throw new Error(created.error);
    const result = executeMcpTool(created.document, 'update_shot', {
      sceneId: 'scene-cast', shotId: (created.data as { id: string }).id,
      characterIds: ['char-cast-a', 'char-cast-b', 'char-cast-c', 'char-cast-a'],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.document.scenes[0].shots[0].characterIds).toEqual(['char-cast-a', 'char-cast-b']);
  });
});

describe('import_image_asset', () => {
  it('imports a validated image and attaches it to a character view', () => {
    let doc = createInitialStudioDocument('Image import test');
    const created = executeMcpTool(doc, 'create_character', { id: 'char-import-test', name: 'Import Test' });
    if (!created.ok) throw new Error(created.error);
    doc = created.document;
    const initialAssetCount = doc.assets.length;
    const dataUrl = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c00"/></svg>');
    const imported = executeMcpTool(doc, 'import_image_asset', { name: 'Test character front', dataUrl, category: 'character', characterId: 'char-import-test', view: 'front' });
    expect(imported.ok).toBe(true);
    expect(imported.data).toMatchObject({ name: 'Test character front', category: 'character', characterId: 'char-import-test', view: 'front', mimeType: 'image/svg+xml' });
    expect(imported.document.assets).toHaveLength(initialAssetCount + 1);
    const assetId = (imported.data as { assetId: string }).assetId;
    expect(imported.document.assets.find(asset => asset.id === assetId)?.dataUrl).toBe(dataUrl);
    expect(imported.document.characters.find(character => character.id === 'char-import-test')?.views.front).toBe(assetId);
  });

  it('rejects invalid image data and missing attachment targets without mutating the document', () => {
    const doc = createInitialStudioDocument('Invalid image import test');
    const invalid = executeMcpTool(doc, 'import_image_asset', { name: 'Bad', dataUrl: 'not-an-image', category: 'background', sceneId: 'missing' });
    expect(invalid.ok).toBe(false);
    expect(invalid.document.assets).toHaveLength(doc.assets.length);
    const missingTarget = executeMcpTool(doc, 'import_image_asset', { name: 'Good', dataUrl: 'data:image/png;base64,aGVsbG8=', category: 'background', sceneId: 'missing' });
    expect(missingTarget.ok).toBe(false);
    expect(missingTarget.document.assets).toHaveLength(doc.assets.length);
  });
});


describe('FAIP direct animation replication protocol', () => {
  it('reconstructs a multi-step scene in one atomic MCP call', () => {
    const doc = createInitialStudioDocument('FAIP test');
    const result = executeMcpTool(doc, 'replicate_animation', {
      spec: {
        version: '1.0',
        name: 'Station arrival',
        operations: [
          { tool: 'create_scene', arguments: { id: 'faip-scene', title: 'Station arrival', location: 'Countryside railway station', timeOfDay: 'sunset' } },
          { tool: 'generate_scene_art', arguments: { sceneId: 'faip-scene' } },
          { tool: 'create_shot', arguments: { sceneId: 'faip-scene', title: 'Wide establishing shot', start: 0, duration: 6, shotType: 'wide' } },
          { tool: 'add_prop', arguments: { sceneId: 'faip-scene', name: 'Steam locomotive', x: 0.2, y: 0.65 } },
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.data as { protocol: string; version: string; operationCount: number }).protocol).toBe('FAIP');
    expect((result.data as { operationCount: number }).operationCount).toBe(4);
    expect(result.document.scenes).toHaveLength(1);
    expect(result.document.scenes[0].shots).toHaveLength(1);
    expect(result.document.scenes[0].props).toHaveLength(1);
    expect(result.document.scenes[0].backgroundAssetId).toBeTruthy();
  });

  it('rolls back the entire blueprint if any instruction fails', () => {
    const doc = createInitialStudioDocument('FAIP rollback');
    const result = executeMcpTool(doc, 'replicate_animation', {
      spec: {
        version: '1.0',
        operations: [
          { tool: 'create_scene', arguments: { id: 'faip-rollback', title: 'Temporary scene', location: 'Test set' } },
          { tool: 'update_scene', arguments: { sceneId: 'missing-scene', title: 'Should fail' } },
        ],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.document.scenes).toHaveLength(0);
    expect(result.error).toContain('operation 2');
  });

  it('rejects unsupported versions, excessive batches and recursive project creation', () => {
    const doc = createInitialStudioDocument('FAIP validation');
    expect(executeMcpTool(doc, 'replicate_animation', { spec: { version: '2.0', operations: [] } }).ok).toBe(false);
    expect(executeMcpTool(doc, 'replicate_animation', { spec: { version: '1.0', operations: Array.from({ length: 257 }, () => ({ tool: 'get_project', arguments: {} })) } }).ok).toBe(false);
    expect(executeMcpTool(doc, 'replicate_animation', { spec: { version: '1.0', operations: [{ tool: 'create_project', arguments: { name: 'Unsafe' } }] } }).ok).toBe(false);
  });
});
