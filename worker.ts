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
  constructor(private readonly state: DurableState) {}

  async fetch(request: Request): Promise<Response> {
    return this.state.blockConcurrencyWhile(async () => {
      const storedDoc = (await this.state.storage.get<StudioDocument>('document')) ?? createInitialStudioDocument();
      const doc = normalizeStudioDocument(storedDoc);
      if (JSON.stringify(doc) !== JSON.stringify(storedDoc)) await this.state.storage.put('document', doc);

      // Same-origin document API used by the Studio UI. MCP tools and the
      // editor now read and write the exact same Durable Object document.
      const pathname = new URL(request.url).pathname;
      if (pathname === '/document' && request.method === 'GET') {
        return jsonResponse({ document: doc });
      }
      if (pathname === '/document' && request.method === 'PUT') {
        try {
          const payload = await request.json() as { document?: Partial<StudioDocument> };
          if (!payload.document?.project || !Array.isArray(payload.document.project.tracks)) {
            return jsonResponse({ error: 'Invalid Studio document.' }, 400);
          }
          // The main editor only owns the timeline project. Preserve Studio Hub
          // metadata (characters, scenes, dialogue, assets and render settings)
          // when it writes a project-only update.
          const merged: StudioDocument = {
            ...doc,
            ...payload.document,
            project: payload.document.project,
          } as StudioDocument;
          const normalized = normalizeStudioDocument(merged);
          await this.state.storage.put('document', normalized);
          return jsonResponse({ ok: true, document: normalized });
          return jsonResponse({ ok: true, document: doc });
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
            serverInfo: { name: 'supine-studio', version: '0.3.0' },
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
          await this.state.storage.put('document', normalized);
        }

        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            isError: !result.ok,
            content: [{
              type: 'text',
              text: JSON.stringify(
                result.ok
                  ? { ok: true, tool: name, data: result.data }
                  : { ok: false, tool: name, error: result.error },
                null,
                2,
              ),
            }],
          },
        });
      }

      return jsonResponse(
        { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(rpc.method)}` } },
      );
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if ((url.pathname === '/mcp' || url.pathname === '/api/studio') && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/studio' && (request.method === 'GET' || request.method === 'PUT')) {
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
