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