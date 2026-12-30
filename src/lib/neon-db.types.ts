import type { Pool, PoolClient } from "pg";

/**
 * The Next/Vercel adapter returns the existing pg Pool.
 * The Cloudflare adapter returns a request-scoped facade with the same subset
 * of methods used by the application.
 */
export type FrameForgeDatabase = Pick<Pool, "query" | "connect">;
export type FrameForgeDatabaseClient = PoolClient;
