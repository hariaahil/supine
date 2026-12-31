"use client";

// Auth calls go through this application's same-origin /api/auth proxy.
// Import Neon Auth only when a browser-side auth operation runs. Importing
// this package from the SSR module graph can initialize crypto/async work
// during Cloudflare Worker startup, which Workers reject at global scope.
export async function createFrameForgeAuthClient() {
  const { createAuthClient } = await import("@neon/auth/next");
  return createAuthClient();
}
