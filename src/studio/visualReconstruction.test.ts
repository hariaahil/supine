import { describe, expect, it } from 'vitest';
import { createInitialStudioDocument, executeMcpTool } from './mcpRegistry';
import { renderAnimationPreview } from './previewRenderer';

describe('structured visual reconstruction', () => {
  it('creates and attaches an editable layered SVG frame through MCP', () => {
    let doc = createInitialStudioDocument('Reconstruction test');
    const created = executeMcpTool(doc, 'create_scene', {
      id: 'scene-vre-test', title: 'Train countryside', location: 'Open countryside',
    });
    expect(created.ok).toBe(true);
    doc = created.document;
    const result = executeMcpTool(doc, 'reconstruct_frame', {
      sceneId: 'scene-vre-test',
      blueprint: {
        width: 960,
        height: 540,
        layers: [
          { name: 'Sky', depth: 0, elements: [
            { type: 'rect', x: 0, y: 0, width: 960, height: 540, fill: '#8bc8e8' },
            { type: 'circle', x: 760, y: 90, radius: 48, fill: '#ffe5a0' },
          ] },
          { name: 'Train', depth: 2, elements: [
            { type: 'path', d: 'M 80 350 L 650 350 L 650 445 L 80 445 Z', fill: '#b52e27', stroke: '#282828', strokeWidth: 5 },
            { type: 'rect', x: 140, y: 365, width: 60, height: 35, fill: '#9bc9dc', stroke: '#222', strokeWidth: 3 },
          ] },
        ],
      },
    });
    expect(result.ok).toBe(true);
    const data = result.data as { assetId: string; dataUrl: string; layerCount: number; elementCount: number };
    expect(data.layerCount).toBe(2);
    expect(data.elementCount).toBe(4);
    expect(data.dataUrl).toContain('data:image/svg+xml;charset=utf-8,');
    const svg = decodeURIComponent(data.dataUrl.split(',')[1]);
    expect(svg).toContain('data-layer="Train"');
    expect(svg).toContain('M 80 350');
    expect(result.document.scenes[0].backgroundAssetId).toBe(data.assetId);
    expect(result.document.assets.some(asset => asset.id === data.assetId && asset.category === 'background')).toBe(true);
    const preview = renderAnimationPreview(result.document, { time: 0 });
    const frame = decodeURIComponent(preview.frames[0].dataUrl.split(',')[1]);
    expect(frame).toContain(encodeURIComponent(data.dataUrl).slice(0, 30));
  });

  it('rejects unsafe SVG path data and missing scenes', () => {
    const doc = createInitialStudioDocument('Validation test');
    const missing = executeMcpTool(doc, 'reconstruct_frame', { sceneId: 'missing', blueprint: { width: 100, height: 100, layers: [{ elements: [] }] } });
    expect(missing.ok).toBe(false);
    const created = executeMcpTool(doc, 'create_scene', { id: 'scene-safe', title: 'Safe', location: 'Test' });
    const unsafe = executeMcpTool(created.document, 'reconstruct_frame', {
      sceneId: 'scene-safe',
      blueprint: { width: 100, height: 100, layers: [{ elements: [{ type: 'path', d: 'M0 0<script>alert(1)</script>' }] }] },
    });
    expect(unsafe.ok).toBe(false);
  });
});
