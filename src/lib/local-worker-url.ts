export const DEFAULT_LOCAL_WORKER_URL = "http://127.0.0.1:8765";
export const DEFAULT_REMOTE_WORKER_URL = "https://frameforge-worker.targetbud.com";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const WORKER_PORT = "8765";
const REMOTE_WORKER_ORIGIN = DEFAULT_REMOTE_WORKER_URL;

function parseUrl(value: string): URL {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 512) {
    throw new Error("Enter a valid FrameForge worker URL.");
  }
  try {
    return new URL(value.trim());
  } catch {
    throw new Error("Enter a valid FrameForge worker URL.");
  }
}

function assertNoUrlCredentialsOrSuffix(url: URL, requireRootPath: boolean): void {
  if (url.username || url.password || url.search || url.hash || (requireRootPath && url.pathname !== "/")) {
    throw new Error("The worker URL must not contain credentials, a path, query parameters or a fragment.");
  }
}

export function normalizeWorkerBaseUrl(value: string): string {
  const url = parseUrl(value);
  assertNoUrlCredentialsOrSuffix(url, true);

  if (url.protocol === "https:" && url.origin === REMOTE_WORKER_ORIGIN && url.port === "") {
    return REMOTE_WORKER_ORIGIN;
  }

  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname) && url.port === WORKER_PORT) {
    return url.origin;
  }

  throw new Error(
    "Use http://127.0.0.1:8765 for local access or the approved HTTPS tunnel https://frameforge-worker.targetbud.com.",
  );
}

export function validateWorkerRequestUrl(value: string): URL {
  const url = parseUrl(value);
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Worker requests cannot include URL credentials, query parameters or fragments.");
  }
  normalizeWorkerBaseUrl(url.origin);
  return url;
}
