"use client";

import { createAuthClient } from "@neon/auth/next";

// Auth calls go through this application's same-origin /api/auth proxy.
// Create the client only when a browser-side auth action runs. Instantiating
// it at module scope can perform crypto/async work during Cloudflare Worker
// startup, which Workers reject outside a request handler.
export function createFrameForgeAuthClient() {
  return createAuthClient();
}
