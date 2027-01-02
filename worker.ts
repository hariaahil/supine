import {
  MCP_TOOLS,
  createInitialStudioDocument,
  executeMcpTool,
  type StudioDocument,
} from './src/studio';

interface DurableStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

interface DurableState {
  storage: DurableStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface DurableNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface Env {
  ASSETS: Fetcher;
  STUDIO_STATE: DurableNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function normalizeStudioDocument(input: StudioDocument): StudioDocument {
  const doc = structuredClone(input);
  const rawDuration = Number(doc.project.duration);
  const duration = Number.isFinite(rawDuration) && rawDuration >= 0.1 ? rawDuration : 60;
  doc.project.duration = duration;

  // Reconcile Studio Hub records into the editor's canonical timeline. Older
  // MCP documents may contain scene/character/dialogue metadata without clips.
  const ensureTrack = (kind: 'video' | 'character' | 'voice', name: string) => {
    let track = doc.project.tracks.find(item => item.kind === kind);
    if (!track) {
      track = { id: `track-${kind}-sync`, name, kind, clips: [] };
      doc.project.tracks.push(track);
    }
    return track;
  };
  const sceneTrack = ensureTrack('video', 'Scenes');
  const characterTrack = ensureTrack('character', 'Characters');
  const dialogueTrack = ensureTrack('voice', 'Dialogue');
  let nextSceneStart = sceneTrack.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);

  for (const scene of doc.scenes ?? []) {
    let sceneClip = sceneTrack.clips.find(clip => clip.id === scene.id);
    if (!sceneClip) {
      const shotEnd = (scene.shots ?? []).reduce((end, shot) => Math.max(end, shot.start + shot.duration), 0);
      const sceneDuration = Math.max(4, Math.min(8, shotEnd || 8));
      const remaining = duration - nextSceneStart;
      if (remaining <= 0) break;
      sceneClip = {
        id: scene.id,
        name: scene.title,
        start: nextSceneStart,
        duration: Math.min(sceneDuration, remaining),
        color: '#3978aa',
      };
      sceneTrack.clips.push(sceneClip);
    } else {
      sceneClip.name = scene.title;
    }
    nextSceneStart = Math.max(nextSceneStart, sceneClip.start + sceneClip.duration);

    for (const characterId of scene.characterIds ?? []) {
      const character = doc.characters.find(item => item.id === characterId);
      if (!character) continue;
      const id = `scene-character-${scene.id}-${characterId}`;
      const existing = characterTrack.clips.find(clip => clip.id === id);
      const clip = {
        id,
        name: character.name,
        start: sceneClip.start,
        duration: Math.max(0.1, Math.min(sceneClip.duration, duration - sceneClip.start)),
        color: '#8058b8',
      };
      if (existing) Object.assign(existing, clip);
      else characterTrack.clips.push(clip);
    }
  }

  for (const line of doc.dialogue ?? []) {
    const character = doc.characters.find(item => item.id === line.characterId);
    const clip = {
      id: line.id,
      name: character ? `${character.name}: ${line.text}` : line.text,
      start: Math.max(0, Math.min(line.start, Math.max(0, duration - 0.1))),
      duration: Math.max(0.1, Math.min(line.duration, duration - Math.max(0, Math.min(line.start, Math.max(0, duration - 0.1))))),
      color: '#ad7a3d',
    };
    const existing = dialogueTrack.clips.find(item => item.id === line.id);
    if (existing) Object.assign(existing, clip);
    else dialogueTrack.clips.push(clip);
  }

  for (const track of doc.project.tracks) {
    for (const clip of track.clips) {
      const rawStart = Number(clip.start);
      const start = Math.max(0, Math.min(Number.isFinite(rawStart) ? rawStart : 0, Math.max(0, duration - 0.1)));
      const rawClipDuration = Number(clip.duration);
      clip.start = start;
      clip.duration = Math.max(0.1, Math.min(Number.isFinite(rawClipDuration) ? rawClipDuration : 0.1, duration - start));
    }
  }
  return doc;
}

/** Convert a renderer data URL into an MCP image-content payload so the
 * connected model can inspect pixels instead of receiving opaque SVG strings. */
function imageDataFromDataUrl(dataUrl: string): { data: string; mimeType: string } {
  const separator = dataUrl.indexOf(',');
  if (separator < 0) throw new Error('Invalid frame data URL.');
  const mimeType = dataUrl.slice(5, dataUrl.indexOf(';', 5));
  if (!mimeType.startsWith('image/')) throw new Error('Frame is not an image.');
  const svgOrImage = decodeURIComponent(dataUrl.slice(separator + 1));
  const bytes = new TextEncoder().encode(svgOrImage);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return { data: btoa(binary), mimeType };
}

function imageContentFromDataUrl(dataUrl: string): { type: 'image'; data: string; mimeType: string } {
  return { type: 'image', ...imageDataFromDataUrl(dataUrl) };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

/**
 * A single Durable Object owns the canonical Studio document. Serializing
 * requests here prevents concurrent MCP calls from overwriting one another,
 * and storage survives Worker isolate restarts.
 */
export class StudioStateDO {
  private requestQueue: Promise<void> = Promise.resolve();

  constructor(private readonly state: DurableState, private readonly env: Env) {
  }

  private async supabaseRequest(path: string, init: RequestInit = {}): Promise<any> {
    const key = this.env.SUPABASE_ANON_KEY;
    const response = await fetch(`${this.env.SUPABASE_URL}/functions/v1/studio-backend/${path}`, {
      ...init,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) throw new Error(`Supabase backend ${response.status}: ${await response.text()}`);
    return response.json();
  }

  private async persistStore(store: { activeProjectId: string; items: StudioDocument[] }, doc: StudioDocument): Promise<void> {
    // Supabase is the shared canonical store. Keep the Durable Object snapshot
    // as a recovery copy so temporary network/backend failures do not take Studio offline.
    try {
      await this.supabaseRequest('state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeProjectId: store.activeProjectId, projects: store.items }),
      });
    } catch (error) {
      console.error('Studio Supabase write failed; retaining the Durable Object snapshot', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    await this.state.storage.put('projects', store);
    await this.state.storage.put('document', doc);
  }

  async fetch(request: Request): Promise<Response> {
    const operation = this.requestQueue.then(async () => {
      try {
        return await this.handleRequest(request);
      } catch (error) {
        console.error('Unhandled Studio Durable Object request error', {
          path: new URL(request.url).pathname,
          message: error instanceof Error ? error.stack || error.message : String(error),
        });
        return jsonResponse({ error: 'Studio backend request failed.', detail: error instanceof Error ? error.message : String(error) }, 500);
      }
    });
    this.requestQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private async handleRequest(request: Request): Promise<Response> {
      type ProjectStore = { activeProjectId: string; items: StudioDocument[] };
      // Supabase is canonical. Durable Object storage remains a recovery fallback.
      let remoteState: { active_project_id?: string; projects?: StudioDocument[] } | null = null;
      try {
        const result = await this.supabaseRequest('state');
        const candidate = result?.state;
        if (candidate && typeof candidate.active_project_id === 'string' && Array.isArray(candidate.projects)) {
          remoteState = candidate;
        } else if (candidate) {
          console.error('Ignoring malformed Supabase Studio state; using the local recovery snapshot');
        }
        console.info('Studio Supabase state checked', { workspaceId: 'primary', found: !!remoteState });
      } catch (error) {
        console.error('Studio Supabase read failed; loading the Durable Object snapshot', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
      const storedDoc = await this.state.storage.get<StudioDocument>('document');
      const isStudioDocument = (value: unknown): value is StudioDocument => {
        if (!value || typeof value !== 'object') return false;
        const candidate = value as Partial<StudioDocument>;
        return !!candidate.project && typeof candidate.project.id === 'string' &&
          Array.isArray(candidate.project.tracks);
      };
      let store: ProjectStore | undefined;
      if (remoteState) {
        store = { activeProjectId: remoteState.active_project_id!, items: remoteState.projects! };
      } else {
        const cached = await this.state.storage.get<unknown>('projects');
        if (cached && typeof cached === 'object' && Array.isArray((cached as Partial<ProjectStore>).items)) {
          const candidate = cached as ProjectStore;
          const validItems = candidate.items.filter(isStudioDocument);
          if (validItems.length) {
            store = {
              activeProjectId: typeof candidate.activeProjectId === 'string' ? candidate.activeProjectId : validItems[0].project.id,
              items: validItems,
            };
          }
        } else if (Array.isArray(cached)) {
          const validItems = cached.filter(isStudioDocument);
          if (validItems.length) store = { activeProjectId: validItems[0].project.id, items: validItems };
        } else if (isStudioDocument(cached)) {
          store = { activeProjectId: cached.project.id, items: [cached] };
        }
        if (!store) {
          const legacy = normalizeStudioDocument(isStudioDocument(storedDoc) ? storedDoc : createInitialStudioDocument());
          store = { activeProjectId: legacy.project.id, items: [legacy] };
        }
      }
      store.items = store.items.filter(isStudioDocument).map(normalizeStudioDocument);
      if (!store.items.length) {
        const fallback = normalizeStudioDocument(createInitialStudioDocument());
        store = { activeProjectId: fallback.project.id, items: [fallback] };
      }
      if (!store.items.length) store.items = [createInitialStudioDocument()];
      if (!store.items.some(item => item.project.id === store!.activeProjectId)) {
        store.activeProjectId = store.items[0].project.id;
      }
      const activeIndex = store.items.findIndex(item => item.project.id === store!.activeProjectId);
      let doc = store.items[activeIndex] ?? store.items[0];
      if (!remoteState) {
        console.info('Migrating existing Studio state into Supabase', { projectCount: store.items.length, activeProjectId: store.activeProjectId });
        await this.persistStore(store, doc);
        console.info('Studio state migration into Supabase attempted', { projectCount: store.items.length });
      } else {
        await this.state.storage.put('projects', store);
        await this.state.storage.put('document', doc);
      }

      // Same-origin document API used by the Studio UI. MCP tools and the
      // editor now read and write the exact same Durable Object document.
      const pathname = new URL(request.url).pathname;
      if (pathname === '/document' && request.method === 'GET') {
        return jsonResponse({ document: doc, activeProjectId: store.activeProjectId,
          projects: store.items.map(item => ({ id: item.project.id, name: item.project.name })) });
      }
      if (pathname === '/document' && request.method === 'POST') {
        try {
          const payload = await request.json() as { action?: string; projectId?: string; name?: string };
          const action = payload.action;
          if (action === 'delete-all') {
            // Replace the entire workspace with one clean starter project. The old
            // project documents, timelines, characters, scenes, assets and render jobs
            // are removed from the canonical Supabase JSON and Durable Object snapshots.
            const fresh = createInitialStudioDocument('Untitled Project');
            fresh.project.id = crypto.randomUUID();
            fresh.project.tracks = fresh.project.tracks.map(track => ({ ...track, clips: [] }));
            fresh.scenes = [];
            fresh.characters = [];
            fresh.dialogue = [];
            fresh.assets = [];
            fresh.renderJobs = [];
            fresh.screenplay = { ...fresh.screenplay, acts: [], rawText: '' };
            store.items = [fresh];
            store.activeProjectId = fresh.project.id;
          } else if (action === 'create') {
            const fresh = createInitialStudioDocument(payload.name?.trim() || 'Untitled Project');
            fresh.project.id = crypto.randomUUID();
            fresh.project.tracks = fresh.project.tracks.map(track => ({ ...track, clips: [] }));
            fresh.scenes = [];
            fresh.characters = [];
            fresh.dialogue = [];
            fresh.assets = [];
            store.items.push(fresh);
            store.activeProjectId = fresh.project.id;
          } else if (action === 'switch') {
            if (!store.items.some(item => item.project.id === payload.projectId)) return jsonResponse({ error: 'Project not found.' }, 404);
            store.activeProjectId = payload.projectId!;
          } else if (action === 'rename') {
            const target = store.items.find(item => item.project.id === (payload.projectId || store.activeProjectId));
            if (!target || !payload.name?.trim()) return jsonResponse({ error: 'Project name is required.' }, 400);
            target.project.name = payload.name.trim();
            target.project.revision += 1;
          } else if (action === 'duplicate') {
            const source = store.items.find(item => item.project.id === (payload.projectId || store.activeProjectId));
            if (!source) return jsonResponse({ error: 'Project not found.' }, 404);
            const copy = structuredClone(source);
            copy.project.id = crypto.randomUUID();
            copy.project.name = payload.name?.trim() || source.project.name + ' Copy';
            copy.project.revision = 1;
            store.items.push(copy);
            store.activeProjectId = copy.project.id;
          } else if (action === 'delete') {
            if (store.items.length <= 1) return jsonResponse({ error: 'At least one project must remain.' }, 400);
            store.items = store.items.filter(item => item.project.id !== payload.projectId);
            if (store.activeProjectId === payload.projectId) store.activeProjectId = store.items[0].project.id;
          } else return jsonResponse({ error: 'Unknown project action.' }, 400);
          doc = store.items.find(item => item.project.id === store.activeProjectId)!;
          await this.persistStore(store, doc);
          return jsonResponse({ ok: true, document: doc, activeProjectId: store.activeProjectId,
            projects: store.items.map(item => ({ id: item.project.id, name: item.project.name })) });
        } catch {
          return jsonResponse({ error: 'Invalid project request.' }, 400);
        }
      }
      if (pathname === '/document' && request.method === 'PUT') {
        try {
          const payload = await request.json() as { document?: Partial<StudioDocument>; projectId?: string };
          const targetIndex = store.items.findIndex(item => item.project.id === (payload.projectId || store.activeProjectId));
          if (targetIndex < 0) return jsonResponse({ error: 'Project not found.' }, 404);
          if (!payload.document?.project || !Array.isArray(payload.document.project.tracks)) {
            return jsonResponse({ error: 'Invalid Studio document.' }, 400);
          }
          // The main editor only owns the timeline project. Preserve Studio Hub
          // metadata (characters, scenes, dialogue, assets and render settings)
          // when it writes a project-only update.
          const base = store.items[targetIndex];
          const merged: StudioDocument = { ...base, ...payload.document, project: payload.document.project } as StudioDocument;
          const normalized = normalizeStudioDocument(merged);
          store.items[targetIndex] = normalized;
          if (store.activeProjectId === normalized.project.id) doc = normalized;
          await this.persistStore(store, doc);
          return jsonResponse({ ok: true, document: normalized, activeProjectId: store.activeProjectId,
            projects: store.items.map(item => ({ id: item.project.id, name: item.project.name })) });
        } catch {
          return jsonResponse({ error: 'Invalid JSON document.' }, 400);
        }
      }

      let rpc: JsonRpcRequest;
      try {
        rpc = (await request.json()) as JsonRpcRequest;
      } catch {
        return jsonResponse(
          { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
          400,
        );
      }

      const id = rpc.id ?? null;

      // MCP notifications are valid JSON-RPC messages but have no response body.
      // Returning 404 for notifications/initialized breaks Streamable HTTP clients
      // immediately after a successful initialize handshake.
      if (typeof rpc.method === 'string' && rpc.method.startsWith('notifications/')) {
        return new Response(null, { status: 202, headers: CORS_HEADERS });
      }

      if (rpc.method === 'ping') {
        return jsonResponse({ jsonrpc: '2.0', id, result: {} });
      }

      if (rpc.method === 'initialize') {
        const requestedVersion = String(rpc.params?.protocolVersion ?? '');
        const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
        const protocolVersion = supportedVersions.includes(requestedVersion) ? requestedVersion : '2024-11-05';
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'supine-studio', version: '0.4.0' },
          },
        });
      }

      if (rpc.method === 'tools/list') {
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOLS.map(tool => ({
              name: tool.name,
              description: tool.description,
              inputSchema: {
                ...tool.inputSchema,
                ...(tool.requiredParams.length ? { required: tool.requiredParams } : {}),
              },
            })),
          },
        });
      }

      if (rpc.method === 'tools/call') {
        const name = String(rpc.params?.name ?? '');
        const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
        const result = executeMcpTool(doc, name, args);

        if (result.ok) {
          const normalized = normalizeStudioDocument(result.document);
          if (name === 'create_project' && store.items.some(item => item.project.id === normalized.project.id)) normalized.project.id = crypto.randomUUID();
          if (name === 'create_project' || name === 'duplicate_project') {
            store.items.push(normalized);
            store.activeProjectId = normalized.project.id;
          } else {
            const index = store.items.findIndex(item => item.project.id === store.activeProjectId);
            if (index >= 0) store.items[index] = normalized;
          }
          doc = store.items.find(item => item.project.id === store.activeProjectId)!;
          await this.persistStore(store, doc);
        }

        const content: Array<Record<string, unknown>> = [];
        if (result.ok && name === 'preview_animation' && result.data && typeof result.data === 'object') {
          const preview = result.data as {
            start: number; end: number; fps: number; duration: number;
            width: number; height: number;
            frames: Array<{ index: number; time: number; width: number; height: number; dataUrl: string; mimeType: string }>;
            contactSheet: { width: number; height: number; columns: number; rows: number; dataUrl: string; mimeType: string };
            sceneIds: string[]; characterIds: string[];
          };
          const includeFrameData = args.includeFrameData === true;
          const includeContactSheetData = args.includeContactSheetData === true;
          content.push({
            type: 'text',
            text: JSON.stringify({
              ok: true,
              tool: name,
              summary: {
                start: preview.start, end: preview.end, fps: preview.fps,
                duration: preview.duration, width: preview.width, height: preview.height,
                frameCount: preview.frames.length,
                sceneIds: preview.sceneIds, characterIds: preview.characterIds,
                frameDataIncluded: includeFrameData,
                contactSheetDataIncluded: includeContactSheetData,
                instruction: 'Inspect every returned frame in order. Each image is an actual rendered frame. Report defects by frame index and timestamp, then correct, replace or recreate the affected shot and re-render.',
              },
              frames: preview.frames.map(frame => ({
                index: frame.index, time: frame.time, width: frame.width, height: frame.height,
                ...(includeFrameData ? { mimeType: frame.mimeType, imageData: imageDataFromDataUrl(frame.dataUrl).data } : {}),
              })),
              ...(includeContactSheetData ? {
                contactSheet: {
                  width: preview.contactSheet.width, height: preview.contactSheet.height,
                  columns: preview.contactSheet.columns, rows: preview.contactSheet.rows,
                  mimeType: preview.contactSheet.mimeType,
                  imageData: imageDataFromDataUrl(preview.contactSheet.dataUrl).data,
                },
              } : {}),
            }, null, 2),
          });
          if (includeContactSheetData) {
            content.push({ type: 'text', text: 'CONTACT SHEET — all requested frames in timeline order' });
            content.push(imageContentFromDataUrl(preview.contactSheet.dataUrl));
          }
          if (includeFrameData || !includeContactSheetData) {
            for (const frame of preview.frames) {
              content.push({ type: 'text', text: `FRAME ${frame.index} — ${frame.time.toFixed(3)}s` });
              content.push(imageContentFromDataUrl(frame.dataUrl));
            }
          }
        } else {
          content.push({
            type: 'text',
            text: JSON.stringify(
              result.ok
                ? { ok: true, tool: name, data: result.data }
                : { ok: false, tool: name, error: result.error },
              null,
              2,
            ),
          });
        }

        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: { isError: !result.ok, content },
        });
      }

      return jsonResponse(
        { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(rpc.method)}` } },
      );
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if ((url.pathname === '/mcp' || url.pathname === '/api/studio') && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/studio' && ['GET', 'PUT', 'POST'].includes(request.method)) {
      const id = env.STUDIO_STATE.idFromName('supine-studio-primary');
      const target = new URL(request.url);
      target.pathname = '/document';
      return env.STUDIO_STATE.get(id).fetch(new Request(target, request));
    }

    // Keep the Studio UI at the root domain. Only the trailing-slash MCP
    // endpoint redirects to the canonical /mcp route.
    if (url.pathname === '/mcp/') {
      url.pathname = '/mcp';
      return Response.redirect(url.toString(), 308);
    }

    // Streamable HTTP permits servers to omit the optional server-to-client
    // event stream. Explicitly return 405 instead of falling through to the SPA.
    if (url.pathname === '/mcp' && request.method === 'GET') {
      return new Response('MCP server-to-client streaming is not supported.', {
        status: 405,
        headers: { ...CORS_HEADERS, Allow: 'POST, OPTIONS' },
      });
    }

    if (url.pathname === '/mcp' && request.method === 'POST') {
      const id = env.STUDIO_STATE.idFromName('supine-studio-primary');
      return env.STUDIO_STATE.get(id).fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
