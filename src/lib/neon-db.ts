import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
import type { FrameForgeDatabase } from "./neon-db.types";

declare global {
  // Reuse a single pool across Next.js development reloads and warm Vercel instances.
  var frameForgePgPool: Pool | undefined;
}

export function getFrameForgePool(): FrameForgeDatabase {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured for the FrameForge cloud API.");
  }

  if (!globalThis.frameForgePgPool) {
    globalThis.frameForgePgPool = new Pool({
      connectionString,
      max: 2,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      maxUses: 7_500,
      application_name: "frameforge-web",
    });
  }

  const pool = globalThis.frameForgePgPool;
  return {
    query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: unknown[],
    ): Promise<QueryResult<R>> {
      return pool.query<R>(text, values);
    },
    connect: () => pool.connect(),
  };
}
