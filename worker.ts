import {
  MCP_TOOLS,
  createInitialStudioDocument,
  executeMcpTool,
  type StudioDocument,
} from './src/studio';

interface Env {
  ASSETS: Fetcher;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

let inMemoryDoc: StudioDocument = createInitialStudioDocument();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS' && url.pathname === '/mcp') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/' || url.pathname === '/mcp/') {
      url.pathname = '/mcp';
      return Response.redirect(url.toString(), 308);
    }

    if (url.pathname === '/mcp' && request.method === 'POST') {
      let rpc: JsonRpcRequest;
      try {
        rpc = (await request.json()) as JsonRpcRequest;
      } catch {
        return jsonResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
      }

      const id = rpc.id ?? null;

      if (rpc.method === 'initialize') {
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'supine-studio', version: '0.2.0' },
          },
        });
      }

      if (rpc.method === 'tools/list') {
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOLS.map(t => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
            })),
          },
        });
      }

      if (rpc.method === 'tools/call') {
        const name = String(rpc.params?.name ?? '');
        const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
        const result = executeMcpTool(inMemoryDoc, name, args);
        if (result.ok) {
          inMemoryDoc = result.document;
        }
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            isError: !result.ok,
            content: [
              {
                type: 'text',
                text: JSON.stringify(result.ok ? { ok: true, tool: name, data: result.data } : { ok: false, tool: name, error: result.error }, null, 2),
              },
            ],
          },
        });
      }

      return jsonResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${String(rpc.method)}` },
      }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
