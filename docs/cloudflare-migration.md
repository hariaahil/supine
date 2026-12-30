# FrameForge on Cloudflare Workers

This migration runs the Next.js App Router application through Cloudflare's `vinext` adapter and Workers Vite plugin. It keeps the existing Neon PostgreSQL/Auth project and the Windows local rendering worker. The existing Vercel Production URL and configuration are retained as a fallback.

## Current deployment topology

- Dashboard and server routes: Cloudflare Worker `frameforge-studio`.
- Production URL: `https://frameforge-studio.thari6262.workers.dev`.
- Source: GitHub repository `hariaahil/supine`, branch `feature/3d-video-creator-studio`.
- Deploys: Cloudflare Workers Builds runs on pushes to the connected branch.
- Database: existing Neon project `super-dust-71459427`, database `frameforge`, main branch.
- Database connection: Cloudflare Hyperdrive binding `HYPERDRIVE`, using `pg` 8.23.1.
- Auth: existing Neon Auth project; Cloudflare Worker uses the same auth base URL and JWKS URL.
- Local rendering: existing Windows loopback worker on `127.0.0.1:8765`. It is not moved to the cloud.

## Cloudflare runtime configuration

The Cloudflare Worker is connected to the GitHub branch above. Its current build checks run:

- `npm install && npx vinext check && npx cf workers types && npx tsc --noEmit --project tsconfig.cloudflare.json`
- `npx cf deploy --force`

Required Cloudflare Worker secrets:

- `NEON_AUTH_COOKIE_SECRET`: random cookie signing secret with at least 32 characters.
- `FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY`: base64-encoded 32-byte AES-256-GCM key. Keep it stable after credentials have been saved.

Optional hosted planner secret:

- `GROQ_API_KEY`: Groq Free-plan API key used only by the optional hosted research/planning endpoint. Add it under **Cloudflare Dashboard → Workers & Pages → frameforge-studio → Settings → Variables and Secrets**. Do not use a `NEXT_PUBLIC_` variable and never commit the key.
- Without this key, **Use hosted planner** returns HTTP 503 with setup instructions. **Automatic Production · Local AI** does not require it and uses DDGS + Ollama on the Windows PC.

The account's existing Hyperdrive configuration is `frameforge-neon`. Its ID is a resource identifier, not a password. Do not paste a Neon database password into GitHub, source files, chat, or build logs.

## Verify the deployment

Open:

- `https://frameforge-studio.thari6262.workers.dev/api/health` — expected `{"ok":true,"service":"frameforge","database":"connected"}`.
- `https://frameforge-studio.thari6262.workers.dev` — the dashboard should load.

Then test in order: sign in, list projects, load credits, save and retrieve PC credentials, connect the local worker, submit Local Automatic Production, and play/download a validated MP4. A healthy landing page alone is not a complete migration sign-off.

The workers.dev origin must remain in Neon Auth trusted origins. Keep all existing Vercel origins until the Cloudflare sign-in test succeeds.

## Local worker CORS and pairing

`worker/run-worker.ps1` allows the Cloudflare hostname. Restart the worker after updating the local repository so its CORS allowlist includes the new origin. The worker must stay bound to loopback and must not be exposed to the LAN or public internet.

On Windows:

1. Install Ollama and run `ollama pull qwen2.5:7b`.
2. Install Blender, FFmpeg (including FFprobe), Piper and a Piper voice model.
3. Set `FRAMEFORGE_PIPER_MODEL` to the full path of the Piper `.onnx` model.
4. Run `worker/run-worker.ps1` from the repository root and keep the terminal open.
5. Open `http://127.0.0.1:8765/health`; after startup, the bearer token is stored at `%USERPROFILE%\.frameforge\worker.token`.
6. Sign in to the Cloudflare dashboard, paste the token into **Connect your PC**, and grant Chrome's loopback network permission when prompted.

The worker remains available only at `127.0.0.1`. Do not expose port 8765 publicly.

## Rollback

Until sign-in, project access, local pairing and a validated MP4 have all been tested, keep Vercel Production unchanged. A failed Cloudflare deployment can be fixed or rolled back without changing the Vercel site or Neon data. Only after verification should a custom domain be connected to the Cloudflare Worker.
