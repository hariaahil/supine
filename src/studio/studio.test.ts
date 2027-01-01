import { describe, expect, it } from 'vitest';
import {
  addCostume,
  applyExpression,
  blendKeyframes,
  createCharacter,
  createExtendedMotionKeyframes,
  createInitialStudioDocument,
  createScene,
  createShot,
  executeMcpTool,
  findRigHierarchyIssues,
  generateLipSyncCues,
  isProductionReady,
  MCP_TOOLS,
  sampleCamera,
  sampleVisemeAtTime,
  validateStudioDocument,
} from './index';

describe('Character & Rigging Engine', () => {
  it('creates a valid humanoid rig with no broken hierarchy links', () => {
    const ch = createCharacter({ id: 'hero', name: 'Hero', role: 'Lead' });
    expect(ch.rig.bones.length).toBeGreaterThan(10);
    expect(findRigHierarchyIssues(ch.rig)).toEqual([]);
  });

  it('applies facial expressions and costume variants', () => {
    const ch = createCharacter({ id: 'hero', name: 'Hero' });
    const happy = applyExpression(ch, 'happy');
    expect(happy.expression).toBe('happy');
    expect(happy.rig.facial.mouthSmile).toBeGreaterThan(0.5);

    const dressed = addCostume(happy, {
      id: 'armor',
      name: 'Golden Armor',
      primaryColor: '#f1c40f',
      secondaryColor: '#2c3e50',
      accentColor: '#e74c3c',
    });
    expect(dressed.activeCostumeId).toBe('armor');
    expect(dressed.costumes).toHaveLength(2);
  });
});

describe('Animation & Lip-Sync Engine', () => {
  it('generates extended motion presets and blends keyframes', () => {
    const jump = createExtendedMotionKeyframes(2, 'jump');
    const walk = createExtendedMotionKeyframes(2, 'walk');
    expect(jump.length).toBeGreaterThanOrEqual(3);
    const blended = blendKeyframes(jump, walk, 0.5, 2, 5);
    expect(blended).toHaveLength(5);
  });

  it('generates deterministic viseme lip-sync cues from dialogue text', () => {
    const cues = generateLipSyncCues('Hello world', 1, 2);
    expect(cues.length).toBeGreaterThan(0);
    const viseme = sampleVisemeAtTime(cues, 1.05);
    expect(typeof viseme).toBe('string');
  });
});

describe('Scene, Camera & VFX Engine', () => {
  it('creates scenes and auto-framed shots with interpolated camera movement', () => {
    const scene = createScene({ id: 's1', title: 'Opening', location: 'Forest', timeOfDay: 'sunset' });
    const shot = createShot({ id: 'sh1', sceneId: scene.id, title: 'Hero close-up', start: 0, duration: 4, shotType: 'close-up' });
    shot.cameraKeyframes.push({ id: 'cam-1', time: 4, x: 0.2, y: -0.1, zoom: 2.2, rotation: 0, shake: 0, depthOfField: 0.5 });
    const mid = sampleCamera(shot.cameraKeyframes, 2);
    expect(mid.zoom).toBeGreaterThan(1.85);
    expect(mid.zoom).toBeLessThan(2.2);
  });
});

describe('QA Engine & MCP Tool Registry', () => {
  it('exposes all 32+ structured MCP tools', () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(32);
    expect(new Set(MCP_TOOLS.map(t => t.name)).size).toBe(MCP_TOOLS.length);
  });

  it('executes an end-to-end movie workflow via MCP tools', () => {
    let doc = createInitialStudioDocument('Acceptance Test Movie');
    let res = executeMcpTool(doc, 'create_character', { id: 'maya', name: 'Maya', role: 'Hero' });
    expect(res.ok).toBe(true);
    doc = res.document;

    res = executeMcpTool(doc, 'create_scene', { id: 's-roof', title: 'Rooftop', location: 'City Roof', timeOfDay: 'night' });
    expect(res.ok).toBe(true);
    doc = res.document;

    res = executeMcpTool(doc, 'add_character_to_scene', { sceneId: 's-roof', characterId: 'maya' });
    expect(res.ok).toBe(true);
    doc = res.document;

    res = executeMcpTool(doc, 'create_shot', { sceneId: 's-roof', title: 'Maya arrives', start: 0, duration: 4, shotType: 'wide' });
    expect(res.ok).toBe(true);
    doc = res.document;

    res = executeMcpTool(doc, 'add_dialogue', { characterId: 'maya', text: 'We made it!', start: 0.5, duration: 2, emotion: 'happy' });
    expect(res.ok).toBe(true);
    doc = res.document;

    res = executeMcpTool(doc, 'export_movie', { format: 'webm' });
    expect(res.ok).toBe(true);
    doc = res.document;

    const issues = validateStudioDocument(doc);
    expect(issues.some(i => i.severity === 'error')).toBe(false);
    expect(isProductionReady(doc)).toBe(true);
  });

  it('reports validation errors for unknown tools and missing required parameters', () => {
    const doc = createInitialStudioDocument();
    expect(executeMcpTool(doc, 'nonexistent_tool', {}).ok).toBe(false);
    expect(executeMcpTool(doc, 'create_character', {}).ok).toBe(false);
  });
});
