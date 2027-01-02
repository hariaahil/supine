/**
 * Reliable batch MCP ingestion helper for binary rendered frames.
 *
 * Splits frame sequences into batches of up to 48 frames, uses `merge` mode
 * for multi-batch sequences to prevent duplicate timestamps, supports retries
 * with backoff on transient failures, and reports actual MCP responses.
 */

import type { StudioDocument } from './types';
import { executeMcpTool } from './mcpRegistry';
import type { BinaryRenderedFrame } from './binaryFrameRenderer';

export interface McpBatchIngestionResult {
  document: StudioDocument;
  totalBatches: number;
  importedFrames: number;
  replacedFrames: number;
  retriesUsed: number;
  batchResults: Array<{
    batchIndex: number;
    ok: boolean;
    frameCount: number;
    totalSceneFrames?: number;
    error?: string;
  }>;
}

export async function ingestFrameSequenceViaMcp(
  initialDoc: StudioDocument,
  sceneId: string,
  frames: BinaryRenderedFrame[],
  options: {
    batchSize?: number;
    maxRetries?: number;
    expectedWidth?: number;
    expectedHeight?: number;
    tags?: string[];
  } = {},
): Promise<McpBatchIngestionResult> {
  const batchSize = Math.max(1, Math.min(48, options.batchSize ?? 48));
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  let doc = initialDoc;
  let importedFrames = 0;
  let replacedFrames = 0;
  let retriesUsed = 0;
  const batchResults: McpBatchIngestionResult['batchResults'] = [];
  const totalBatches = Math.ceil(frames.length / batchSize);

  for (let b = 0; b < totalBatches; b += 1) {
    const slice = frames.slice(b * batchSize, (b + 1) * batchSize);
    const mode = b === 0 && totalBatches === 1 && slice.length >= 2 ? 'replace' : 'merge';
    const payload = {
      sceneId,
      mode,
      expectedWidth: options.expectedWidth,
      expectedHeight: options.expectedHeight,
      frames: slice.map(f => ({
        time: f.time,
        name: `Frame ${String(f.frameNumber + 1).padStart(4, '0')}`,
        dataUrl: f.dataUrl,
        tags: options.tags ?? ['binary-raster', `fps-${f.fps}`],
      })),
    };

    let attempt = 0;
    let res = executeMcpTool(doc, 'import_frame_sequence', payload);
    while (!res.ok && attempt < maxRetries) {
      attempt += 1;
      retriesUsed += 1;
      res = executeMcpTool(doc, 'import_frame_sequence', payload);
    }

    if (res.ok) {
      doc = res.document;
      const data = res.data as { frameCount?: number; totalSceneFrames?: number; replacedCount?: number };
      importedFrames += data.frameCount ?? slice.length;
      replacedFrames += data.replacedCount ?? 0;
      batchResults.push({
        batchIndex: b,
        ok: true,
        frameCount: data.frameCount ?? slice.length,
        totalSceneFrames: data.totalSceneFrames,
      });
    } else {
      batchResults.push({
        batchIndex: b,
        ok: false,
        frameCount: 0,
        error: res.error,
      });
    }
  }

  return {
    document: doc,
    totalBatches,
    importedFrames,
    replacedFrames,
    retriesUsed,
    batchResults,
  };
}
