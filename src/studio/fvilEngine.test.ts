import { describe, it, expect } from 'vitest';
import { validateFvilDocument, compileFvilToSvg, svgToDataUrl } from './fvilEngine';

describe('fvilEngine', () => {
  it('validates and compiles layered vector artwork with palette tokens, gradients, and Bézier paths', () => {
    const res = validateFvilDocument({
      width: 1024,
      height: 1024,
      palette: { ink: '#1d1822', coat: '#d9534f' },
      gradients: [
        {
          id: 'skyGrad',
          type: 'linear',
          stops: [
            { offset: 0, color: '#3d348b' },
            { offset: 1, color: '#f7b267' },
          ],
        },
      ],
      layers: [
        {
          id: 'legs',
          name: 'Legs',
          shapes: [{ kind: 'rect', x: 460, y: 700, width: 104, height: 220, rx: 16, fill: '$coat', stroke: '$ink', strokeWidth: 6 }],
        },
        {
          id: 'head',
          name: 'Head',
          blendMode: 'normal',
          shapes: [
            { kind: 'circle', cx: 512, cy: 360, r: 95, fill: 'url(#skyGrad)', stroke: '$ink', strokeWidth: 6 },
            { kind: 'path', d: 'M460 390 Q512 430 564 390', stroke: '$ink', strokeWidth: 5, lineCap: 'round' },
          ],
        },
      ],
    });
    expect(res.ok).toBe(true);
    const fullSvg = compileFvilToSvg(res.document!);
    expect(fullSvg).toContain('id="layer-legs"');
    expect(fullSvg).toContain('id="layer-head"');
    expect(fullSvg).toContain('#d9534f');
    expect(fullSvg).toContain('#1d1822');
    expect(fullSvg).toContain('<linearGradient id="skyGrad"');

    const headOnly = compileFvilToSvg(res.document!, ['head']);
    expect(headOnly).toContain('id="layer-head"');
    expect(headOnly).not.toContain('id="layer-legs"');
    expect(svgToDataUrl(headOnly).startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
  });

  it('rejects duplicate layer ids and empty path strings', () => {
    const res = validateFvilDocument({
      width: 512,
      height: 512,
      layers: [
        { id: 'dup', shapes: [{ kind: 'path', d: '   ' }] },
        { id: 'dup', shapes: [] },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});
