import { Client } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
import type { Pool } from "pg";
import type { FrameForgeDatabase } from "./neon-db.types";
import { env } from "cloudflare:workers";

function createClient(): Client {
  const connectionString = env.HYPERDRIVE?.connectionString;
  if (!connectionString) {
    throw new Error("The Cloudflare HYPERDRIVE binding is not configured.");
  }

  return new Client({
    connectionString,
    application_name: "frameforge-workers",
    connectionTimeoutMillis: 5_000,
  });
}

/**
 * Cloudflare Workers must not keep a module-global pg Pool or Client.
 * Each database operation creates a Client backed by Hyperdrive. Hyperdrive
 * pools the origin connection across requests; Workers automatically clean
 * up the edge-side Client connection when the invocation ends.
 *
 * A connected client is still exposed for transaction code (BEGIN/COMMIT).
 * release() is intentionally a no-op because the request lifecycle owns
 * connection cleanup in the Workers runtime.
 */
export function getFrameForgePool(): Pool {
  const adapter: FrameForgeDatabase = {
    async query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: unknown[],
    ): Promise<QueryResult<R>> {
      const client = createClient();
      await client.connect();
      return client.query<R>(text, values);
    },

    async connect() {
      const client = createClient();
      await client.connect();

      return Object.assign(client, {
        release: () => {
          // Cloudflare Workers cleans the edge-side connection at invocation end.
        },
      });
    },
  };

  return adapter as unknown as Pool;
}
