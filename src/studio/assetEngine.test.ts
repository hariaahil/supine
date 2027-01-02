import { describe, expect, it } from 'vitest';
import { generateCharacterArtwork, generateEnvironmentArtwork, generatePropArtwork } from './assetEngine';
import { createCharacter } from './characterEngine';
import { createScene } from './sceneEngine';
import { createInitialStudioDocument, executeMcpTool } from './mcpRegistry';

describe('native 2D visual generators', () => {
  it('creates deterministic, valid SVG character artwork and keeps character identity', () => {
    const character = createCharacter({ id: 'char-akbar', name: 'Akbar', role: 'Emperor', primaryColor: '#8B1E3F', secondaryColor: '#E8C56A' });
    const first = generateCharacterArtwork(character);
    const second = generateCharacterArtwork(character);
    expect(first.dataUrl).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(first.dataUrl).toBe(second.dataUrl);
    expect(first.asset.category).toBe('character');
    expect(first.characterViews?.front).toBe(first.dataUrl);
    expect(first.characterViews?.side).toContain('data:image/svg+xml;charset=utf-8,');
    expect(first.characterViews?.back).toContain('data:image/svg+xml;charset=utf-8,');
    expect(first.characterViews?.turnaround).toContain('data:image/svg+xml;charset=utf-8,');
    const markup = decodeURIComponent(first.dataUrl.split(',')[1]);
    expect(markup).toContain('Akbar');
    expect(first.asset.metadata?.model).toBe('frameforge-native-svg-v3-cel');
    expect(markup).toContain('stroke-opacity=".13"');
    const distinct = generateCharacterArtwork(createCharacter({ id: 'char-different', name: 'Mira', role: 'Explorer' }));
    expect(distinct.dataUrl).not.toBe(first.dataUrl);
  });

  it('generates an environment background and prop as reusable SVG assets', () => {
    const scene = createScene({ id: 'scene-palace', title: 'Royal Durbar', location: 'Mughal Palace', timeOfDay: 'dawn' });
    const background = generateEnvironmentArtwork(scene);
    const prop = generatePropArtwork('Royal throne', scene.id);
    const pot = generatePropArtwork('Khichdi cooking pot', scene.id);
    const lantern = generatePropArtwork('Distant palace lantern', scene.id);
    const pillar = generatePropArtwork('Carved palace pillar', scene.id);
    const pole = generatePropArtwork('Long wooden pole', scene.id);
    const support = generatePropArtwork('Wooden beam support frame', scene.id);
    const fire = generatePropArtwork('Small cooking fire', scene.id);
    expect(background.asset.category).toBe('background');
    expect(background.asset.metadata?.width).toBe(1920);
    const backgroundSvg = decodeURIComponent(background.dataUrl.split(',')[1]);
    expect(backgroundSvg).toContain('viewBox="0 0 1024 1024"');
    expect(backgroundSvg).toContain('preserveAspectRatio="none"');
    expect(prop.asset.category).toBe('prop');
    expect(decodeURIComponent(prop.dataUrl.split(',')[1])).toContain('<svg');
    expect(decodeURIComponent(prop.dataUrl.split(',')[1])).toContain('#7b1e2b');
    expect(decodeURIComponent(lantern.dataUrl.split(',')[1])).toContain('#b98543');
    expect(decodeURIComponent(pot.dataUrl.split(',')[1])).toContain('#4b4f54');
    expect(decodeURIComponent(pot.dataUrl.split(',')[1])).toContain('#d5a64e');
    expect(decodeURIComponent(pot.dataUrl.split(',')[1])).toContain('M380 360');
    expect(decodeURIComponent(pot.dataUrl.split(',')[1])).toContain('C280 395');
    expect(decodeURIComponent(pillar.dataUrl.split(',')[1])).toContain('M350 180');
    expect(decodeURIComponent(pole.dataUrl.split(',')[1])).toContain('M140 220 H884');
    expect(decodeURIComponent(support.dataUrl.split(',')[1])).toContain('M140 220 H884');
    expect(decodeURIComponent(support.dataUrl.split(',')[1])).toContain('M512 245 V555');
    expect(decodeURIComponent(fire.dataUrl.split(',')[1])).toContain('#e65d32');

    const winter = createScene({
      id: 'scene-winter', title: 'The Winter Challenge',
      location: 'Frozen lake outside the Mughal palace', timeOfDay: 'night', weather: 'snow',
    });
    const winterSvg = decodeURIComponent(generateEnvironmentArtwork(winter).dataUrl.split(',')[1]);
    expect(winterSvg).toContain('M0 760');
    expect(winterSvg).toContain('fill="#fff"');
    const hall = createScene({ id: 'scene-hall', title: 'Royal Reward', location: 'Mughal palace throne hall', setting: 'interior' });
    expect(decodeURIComponent(generateEnvironmentArtwork(hall).dataUrl.split(',')[1])).toContain('M80 720');
  });
});

describe('native visual generation MCP tools', () => {
  it('attaches character artwork to the character front view and asset library', () => {
    let doc = createInitialStudioDocument('Asset test');
    const created = executeMcpTool(doc, 'create_character', { id: 'char-test', name: 'Test Hero' });
    if (!created.ok) throw new Error(created.error);
    // Animator MCP character creation now attaches the artwork and all cel layers
    // immediately, making the returned character ready for rig animation.
    expect(created.document.characters[0].views.front).toMatch(/^data:image\/svg\+xml/);
    expect(created.document.assets).toHaveLength(6);
    expect(created.document.assets.filter(asset => asset.tags.includes('cel-layer'))).toHaveLength(5);
    const generated = executeMcpTool(created.document, 'generate_character_art', { characterId: 'char-test' });
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    expect(generated.document.characters[0].views.front).toMatch(/^data:image\/svg\+xml/);
    expect(generated.document.assets).toHaveLength(6);
    expect(generated.document.assets.filter(asset => asset.tags.includes('cel-layer'))).toHaveLength(5);
  });

  it('attaches a generated background and generated prop to the selected scene', () => {
    let doc = createInitialStudioDocument('Scene asset test');
    const created = executeMcpTool(doc, 'create_scene', { id: 'scene-test', title: 'Garden', location: 'Royal garden' });
    if (!created.ok) throw new Error(created.error);
    const background = executeMcpTool(created.document, 'generate_scene_art', { sceneId: 'scene-test' });
    expect(background.ok).toBe(true);
    if (!background.ok) return;
    expect(background.document.scenes[0].backgroundAssetId).toBeTruthy();
    const prop = executeMcpTool(background.document, 'generate_prop_art', { sceneId: 'scene-test', name: 'Brass lantern' });
    expect(prop.ok).toBe(true);
    if (prop.ok) {
      expect(prop.document.scenes[0].props[0].assetId).toBeTruthy();
      expect(prop.document.assets).toHaveLength(2);
      const refreshed = executeMcpTool(prop.document, 'generate_prop_art', { sceneId: 'scene-test', name: 'Brass lantern', x: 0.25, y: 0.6, scale: 2.4 });
      expect(refreshed.ok).toBe(true);
      if (refreshed.ok) {
        expect(refreshed.document.scenes[0].props).toHaveLength(1);
        expect(refreshed.document.scenes[0].props[0]).toMatchObject({ x: 0.25, y: 0.6, scale: 2.4 });
      }
    }
  });
});
