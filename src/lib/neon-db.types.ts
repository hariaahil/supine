import type { QueryResult, QueryResultRow } from "pg";

export interface FrameForgeDatabaseClient {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
  release(err?: Error | boolean): void;
}

export interface FrameForgeDatabase {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
  connect(): Promise<FrameForgeDatabaseClient>;
}
