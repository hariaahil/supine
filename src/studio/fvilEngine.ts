export type FvilBlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

export interface FvilGradientStop {
  offset: number;
  color: string;
  opacity?: number;
}

export interface FvilGradient {
  id: string;
  type: 'linear' | 'radial';
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  r?: number;
  stops: FvilGradientStop[];
}

export interface FvilShapeBase {
  id?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  lineCap?: 'butt' | 'round' | 'square';
  lineJoin?: 'miter' | 'round' | 'bevel';
  opacity?: number;
  transform?: string;
}

export interface FvilPathShape extends FvilShapeBase {
  kind: 'path';
  d: string;
}

export interface FvilEllipseShape extends FvilShapeBase {
  kind: 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface FvilCircleShape extends FvilShapeBase {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
}

export interface FvilRectShape extends FvilShapeBase {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
  ry?: number;
}

export interface FvilPolygonShape extends FvilShapeBase {
  kind: 'polygon';
  points: string;
}

export interface FvilLineShape extends FvilShapeBase {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type FvilShape =
  | FvilPathShape
  | FvilEllipseShape
  | FvilCircleShape
  | FvilRectShape
  | FvilPolygonShape
  | FvilLineShape;

export interface FvilLayer {
  id: string;
  name?: string;
  pivot?: { x: number; y: number };
  opacity?: number;
  visible?: boolean;
  blendMode?: FvilBlendMode;
  shapes: FvilShape[];
}

export interface FvilDocument {
  version?: '1.0';
  width: number;
  height: number;
  background?: string;
  gradients?: FvilGradient[];
  palette?: Record<string, string>;
  layers: FvilLayer[];
}

export interface FvilValidationResult {
  ok: boolean;
  errors: string[];
  document?: FvilDocument;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const resolveColor = (value: string | undefined, palette?: Record<string, string>): string | undefined => {
  if (!value) return undefined;
  if (value.startsWith('$') && palette) return palette[value.slice(1)] ?? value;
  return value;
};

export function validateFvilDocument(input: unknown): FvilValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: ['FVIL document must be an object.'] };
  }
  const raw = input as Partial<FvilDocument>;
  const width = num(raw.width, 1024);
  const height = num(raw.height, 1024);
  if (width < 16 || width > 4096) errors.push('width must be between 16 and 4096.');
  if (height < 16 || height > 4096) errors.push('height must be between 16 and 4096.');
  if (!Array.isArray(raw.layers) || raw.layers.length === 0) {
    errors.push('layers must be a non-empty array.');
  } else {
    const seen = new Set<string>();
    raw.layers.forEach((layer, idx) => {
      if (!layer || typeof layer !== 'object') {
        errors.push(`layers[${idx}] must be an object.`);
        return;
      }
      if (!layer.id || typeof layer.id !== 'string') {
        errors.push(`layers[${idx}].id must be a non-empty string.`);
      } else if (seen.has(layer.id)) {
        errors.push(`Duplicate layer id "${layer.id}".`);
      } else {
        seen.add(layer.id);
      }
      if (!Array.isArray(layer.shapes)) {
        errors.push(`layers[${idx}].shapes must be an array.`);
      } else {
        layer.shapes.forEach((shape, sIdx) => {
          if (!shape || typeof shape !== 'object' || !('kind' in shape)) {
            errors.push(`layers[${idx}].shapes[${sIdx}] must have a valid kind.`);
          } else if (shape.kind === 'path' && (typeof shape.d !== 'string' || !shape.d.trim())) {
            errors.push(`layers[${idx}].shapes[${sIdx}].d must be a non-empty SVG path string.`);
          }
        });
      }
    });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    document: {
      version: '1.0',
      width,
      height,
      background: raw.background,
      gradients: raw.gradients,
      palette: raw.palette,
      layers: raw.layers!,
    },
  };
}

function renderAttrs(shape: FvilShapeBase, palette?: Record<string, string>): string {
  const attrs: string[] = [];
  if (shape.id) attrs.push(`id="${esc(shape.id)}"`);
  const fill = resolveColor(shape.fill, palette);
  const stroke = resolveColor(shape.stroke, palette);
  attrs.push(`fill="${fill ? esc(fill) : 'none'}"`);
  if (stroke) attrs.push(`stroke="${esc(stroke)}"`);
  if (shape.strokeWidth !== undefined) attrs.push(`stroke-width="${num(shape.strokeWidth, 1)}"`);
  if (shape.lineCap) attrs.push(`stroke-linecap="${shape.lineCap}"`);
  if (shape.lineJoin) attrs.push(`stroke-linejoin="${shape.lineJoin}"`);
  if (shape.opacity !== undefined) attrs.push(`opacity="${clamp(num(shape.opacity, 1), 0, 1)}"`);
  if (shape.transform) attrs.push(`transform="${esc(shape.transform)}"`);
  return attrs.join(' ');
}

function renderShape(shape: FvilShape, palette?: Record<string, string>): string {
  const a = renderAttrs(shape, palette);
  switch (shape.kind) {
    case 'path':
      return `<path d="${esc(shape.d)}" ${a}/>`;
    case 'ellipse':
      return `<ellipse cx="${num(shape.cx)}" cy="${num(shape.cy)}" rx="${Math.max(0, num(shape.rx))}" ry="${Math.max(0, num(shape.ry))}" ${a}/>`;
    case 'circle':
      return `<circle cx="${num(shape.cx)}" cy="${num(shape.cy)}" r="${Math.max(0, num(shape.r))}" ${a}/>`;
    case 'rect':
      return `<rect x="${num(shape.x)}" y="${num(shape.y)}" width="${Math.max(0, num(shape.width))}" height="${Math.max(0, num(shape.height))}"${shape.rx !== undefined ? ` rx="${num(shape.rx)}"` : ''}${shape.ry !== undefined ? ` ry="${num(shape.ry)}"` : ''} ${a}/>`;
    case 'polygon':
      return `<polygon points="${esc(shape.points)}" ${a}/>`;
    case 'line':
      return `<line x1="${num(shape.x1)}" y1="${num(shape.y1)}" x2="${num(shape.x2)}" y2="${num(shape.y2)}" ${a}/>`;
  }
}

function renderDefs(gradients: FvilGradient[] | undefined, palette?: Record<string, string>): string {
  if (!gradients?.length) return '';
  const body = gradients
    .map(g => {
      const stops = (g.stops ?? [])
        .map(s => {
          const color = resolveColor(s.color, palette) ?? s.color;
          const op = s.opacity !== undefined ? ` stop-opacity="${clamp(num(s.opacity, 1), 0, 1)}"` : '';
          return `<stop offset="${clamp(num(s.offset, 0), 0, 1)}" stop-color="${esc(color)}"${op}/>`;
        })
        .join('');
      if (g.type === 'radial') {
        return `<radialGradient id="${esc(g.id)}" cx="${num(g.cx, 0.5)}" cy="${num(g.cy, 0.5)}" r="${num(g.r, 0.5)}">${stops}</radialGradient>`;
      }
      return `<linearGradient id="${esc(g.id)}" x1="${num(g.x1, 0)}" y1="${num(g.y1, 0)}" x2="${num(g.x2, 0)}" y2="${num(g.y2, 1)}">${stops}</linearGradient>`;
    })
    .join('');
  return `<defs>${body}</defs>`;
}

export function compileFvilToSvg(doc: FvilDocument, layerIds?: string[]): string {
  const filterSet = layerIds ? new Set(layerIds) : null;
  const defs = renderDefs(doc.gradients, doc.palette);
  const bg =
    !filterSet && doc.background
      ? `<rect width="${doc.width}" height="${doc.height}" fill="${esc(resolveColor(doc.background, doc.palette) ?? doc.background)}"/>`
      : '';
  const layers = doc.layers
    .filter(layer => layer.visible !== false && (!filterSet || filterSet.has(layer.id)))
    .map(layer => {
      const op = layer.opacity !== undefined ? ` opacity="${clamp(num(layer.opacity, 1), 0, 1)}"` : '';
      const style = layer.blendMode && layer.blendMode !== 'normal' ? ` style="mix-blend-mode:${layer.blendMode}"` : '';
      const shapes = layer.shapes.map(s => renderShape(s, doc.palette)).join('');
      return `<g id="layer-${esc(layer.id)}"${op}${style}>${shapes}</g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">${defs}${bg}${layers}</svg>`;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
