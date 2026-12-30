"use client";

import { createAuthClient } from "@neon/auth/next";

// Auth calls go through this application's same-origin /api/auth proxy.
// This keeps the browser session cookie on the FrameForge domain.
export const authClient = createAuthClient();
