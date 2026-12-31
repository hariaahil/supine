import { Client } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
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
 * Each operation creates a pg Client backed by Hyperdrive. Hyperdrive pools
 * the origin connection across requests; the Workers runtime owns cleanup of
 * the edge-side connection at the end of the invocation.
 */
export function getFrameForgePool(): FrameForgeDatabase {
  return {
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
        release: (_error?: Error | boolean) => {
          // No-op: Hyperdrive and the Workers invocation lifecycle clean up.
        },
      });
    },
  };
}
