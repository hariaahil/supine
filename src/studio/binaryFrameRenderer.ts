/**
 * Binary raster frame renderer for FrameForge Studio.
 *
 * Generates real RGBA pixel buffers, encodes them into spec-compliant binary PNG
 * frames (with pure TypeScript CRC-32 + zlib stored blocks + Adler-32 so it runs
 * deterministically in browsers, Web Workers, and Node without Python or native deps),
 * validates PNG binary headers, and supports memory-aware batch rendering with
 * checkpoint/resume recovery.
 */

export interface BinaryRenderedFrame {
  frameNumber: number;
  time: number;
  fps: number;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/webp';
  bytes: Uint8Array;
  dataUrl: string;
  byteLength: number;
  /** Optional RGBA pixel buffer retained for visual QA inspection */
  rgba?: Uint8ClampedArray;
}

export interface PngHeaderInfo {
  valid: boolean;
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  error?: string;
}

export interface BatchRenderOptions {
  width: number;
  height: number;
  fps?: number;
  totalFrames: number;
  batchSize?: number;
  /** Resume from a specific frame index after interruption */
  resumeFromFrame?: number;
  retainRgba?: boolean;
  onBatch?: (batch: BinaryRenderedFrame[], batchIndex: number) => void | Promise<void>;
  onProgress?: (completed: number, total: number) => void;
  /** Draw callback that produces an RGBA buffer of length width * height * 4 */
  renderPixels: (frameNumber: number, time: number, width: number, height: number) => Uint8ClampedArray;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Precomputed CRC-32 lookup table (IEEE 802.3)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  const MOD = 65521;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]) % MOD;
    b = (b + a) % MOD;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * Wraps raw scanline bytes in a valid zlib stream using uncompressed stored blocks.
 */
function zlibStore(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const out = new Uint8Array(2 + blockCount * 5 + raw.length + 4);
  let offset = 0;
  // Zlib header (CM=8 deflate, CINFO=7 32K window, FCHECK valid)
  out[offset++] = 0x78;
  out[offset++] = 0x01;

  let pos = 0;
  while (pos < raw.length || (raw.length === 0 && offset === 2)) {
    const len = Math.min(MAX_BLOCK, raw.length - pos);
    const isFinal = pos + len >= raw.length ? 1 : 0;
    out[offset++] = isFinal;
    out[offset++] = len & 0xff;
    out[offset++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[offset++] = nlen & 0xff;
    out[offset++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(pos, pos + len), offset);
    offset += len;
    pos += len;
    if (raw.length === 0) break;
  }

  writeU32BE(out, offset, adler32(raw));
  return out;
}

/**
 * Encodes a raw RGBA pixel buffer into a valid binary PNG file.
 * Preserves exact resolution, 8-bit RGB colour, and alpha transparency.
 */
export function encodeRgbaToPng(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (width <= 0 || height <= 0) throw new Error('PNG width and height must be positive integers.');
  const expected = width * height * 4;
  if (rgba.length !== expected) {
    throw new Error(`Expected ${expected} RGBA bytes for ${width}x${height}, got ${rgba.length}.`);
  }

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const scanlines = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const destRow = y * (stride + 1);
    scanlines[destRow] = 0; // filter type None
    scanlines.set(rgba.subarray(y * stride, (y + 1) * stride), destRow + 1);
  }

  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', zlibStore(scanlines));
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let off = 0;
  out.set(PNG_SIGNATURE, off);
  off += PNG_SIGNATURE.length;
  out.set(ihdrChunk, off);
  off += ihdrChunk.length;
  out.set(idatChunk, off);
  off += idatChunk.length;
  out.set(iendChunk, off);
  return out;
}

/**
 * Inspects a binary PNG buffer and extracts header dimensions and format.
 */
export function inspectPngBinary(bytes: Uint8Array): PngHeaderInfo {
  if (bytes.length < 24) {
    return { valid: false, width: 0, height: 0, bitDepth: 0, colorType: 0, error: 'PNG buffer too short.' };
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return { valid: false, width: 0, height: 0, bitDepth: 0, colorType: 0, error: 'Invalid PNG signature.' };
    }
  }
  const type = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (type !== 'IHDR') {
    return { valid: false, width: 0, height: 0, bitDepth: 0, colorType: 0, error: 'Missing IHDR chunk.' };
  }
  const readU32 = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  return {
    valid: true,
    width: readU32(16),
    height: readU32(20),
    bitDepth: bytes[24],
    colorType: bytes[25],
  };
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function pngBytesToDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${uint8ArrayToBase64(bytes)}`;
}

/**
 * Renders a deterministic sequence of binary PNG frames in memory-aware batches.
 */
export async function renderBinaryFrameSequence(
  options: BatchRenderOptions,
): Promise<BinaryRenderedFrame[]> {
  const fps = options.fps ?? 24;
  const batchSize = Math.max(1, Math.min(48, options.batchSize ?? 48));
  const startFrame = Math.max(0, options.resumeFromFrame ?? 0);
  const allFrames: BinaryRenderedFrame[] = [];
  let batch: BinaryRenderedFrame[] = [];
  let batchIndex = 0;

  for (let frameNumber = startFrame; frameNumber < options.totalFrames; frameNumber += 1) {
    const time = Number((frameNumber / fps).toFixed(6));
    const rgba = options.renderPixels(frameNumber, time, options.width, options.height);
    const bytes = encodeRgbaToPng(rgba, options.width, options.height);
    const frame: BinaryRenderedFrame = {
      frameNumber,
      time,
      fps,
      width: options.width,
      height: options.height,
      mimeType: 'image/png',
      bytes,
      dataUrl: pngBytesToDataUrl(bytes),
      byteLength: bytes.byteLength,
      ...(options.retainRgba ? { rgba } : {}),
    };
    allFrames.push(frame);
    batch.push(frame);

    if (batch.length >= batchSize || frameNumber === options.totalFrames - 1) {
      if (options.onBatch) {
        await options.onBatch(batch, batchIndex);
      }
      batch = [];
      batchIndex += 1;
    }
    if (options.onProgress) {
      options.onProgress(frameNumber + 1, options.totalFrames);
    }
  }

  return allFrames;
}
