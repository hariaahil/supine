import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_LOCAL_WORKER_URL,
  DEFAULT_REMOTE_WORKER_URL,
  normalizeWorkerBaseUrl,
  validateWorkerRequestUrl,
} from "../src/lib/local-worker-url.ts";

test("keeps loopback worker URLs available for same-PC use", () => {
  assert.equal(normalizeWorkerBaseUrl(DEFAULT_LOCAL_WORKER_URL), DEFAULT_LOCAL_WORKER_URL);
  assert.equal(normalizeWorkerBaseUrl("http://localhost:8765/"), "http://localhost:8765");
});

test("accepts only the configured HTTPS Cloudflare tunnel hostname", () => {
  assert.equal(normalizeWorkerBaseUrl(DEFAULT_REMOTE_WORKER_URL), DEFAULT_REMOTE_WORKER_URL);
  assert.equal(
    validateWorkerRequestUrl(DEFAULT_REMOTE_WORKER_URL + "/tools").href,
    DEFAULT_REMOTE_WORKER_URL + "/tools",
  );
});

test("rejects arbitrary remote hosts, non-HTTPS tunnels and unexpected ports", () => {
  assert.throws(() => normalizeWorkerBaseUrl("https://example.com"));
  assert.throws(() => normalizeWorkerBaseUrl("http://frameforge-worker.targetbud.com:8765"));
  assert.throws(() => normalizeWorkerBaseUrl("https://frameforge-worker.targetbud.com:8443"));
  assert.throws(() => normalizeWorkerBaseUrl("http://192.168.1.20:8765"));
});

test("rejects credentials, paths, query strings and fragments in configured base URLs", () => {
  assert.throws(() => normalizeWorkerBaseUrl("https://user:pass@frameforge-worker.targetbud.com"));
  assert.throws(() => normalizeWorkerBaseUrl("https://frameforge-worker.targetbud.com/api"));
  assert.throws(() => normalizeWorkerBaseUrl("https://frameforge-worker.targetbud.com?token=secret"));
  assert.throws(() => normalizeWorkerBaseUrl("https://frameforge-worker.targetbud.com#section"));
});

test("rejects request URLs that could carry a token to another origin or add URL parameters", () => {
  assert.throws(() => validateWorkerRequestUrl("https://attacker.example/tools"));
  assert.throws(() => validateWorkerRequestUrl("https://frameforge-worker.targetbud.com/tools?token=secret"));
  assert.throws(() => validateWorkerRequestUrl("https://user@frameforge-worker.targetbud.com/tools"));
});
