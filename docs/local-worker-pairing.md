# Local PC pairing and credential security

FrameForge's local worker remains bound to `127.0.0.1:8765`. For remote browser access, a Cloudflare Tunnel can proxy only that loopback origin; no router port is opened, and Ollama, Blender or other local services are not published.

## One-time account pairing

1. Sign in to FrameForge using the account that should own the PC connection.
2. Start the worker on the Windows PC.
3. On the first connection only, paste the value from `%USERPROFILE%\.frameforge\worker.token` and choose **Save & connect PC**.
4. The dashboard verifies the token against the local worker's authenticated `/tools` endpoint, then sends it over HTTPS to `PUT /api/local-worker/credential`.
5. The API validates the signed-in Neon Auth user and encrypts the token with AES-256-GCM before storing it in `frameforge.local_worker_credentials`.

After pairing, the dashboard calls `GET /api/local-worker/credential` when the same account opens FrameForge. The API decrypts the credential only for that authenticated account; the dashboard keeps it in React memory and reconnects to the local worker when the PC is online. The token is not written to browser localStorage, sessionStorage, cookies, logs or plaintext database columns.

The account's row stores the encrypted token, 12-byte nonce, 16-byte GCM authentication tag, a non-reversible 12-character SHA-256 fingerprint, a device label and timestamps. The encryption key is derived with HKDF-SHA-256 from the dedicated server-only `FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY` (a base64-encoded 32-byte secret), using a separate FrameForge context string. The same key must be configured for Preview, Production and any self-hosted web instance that reads the shared credential table. It is kept separate from the Neon Auth cookie-signing key.

## Remote PC access through Cloudflare Tunnel

The supported remote worker URL is exactly `https://frameforge-worker.targetbud.com`. Configure the Cloudflare Tunnel's published application to forward that hostname to `http://127.0.0.1:8765`, with a final catch-all `http_status:404` ingress rule. Keep `cloudflared` and the worker running on the production PC. Do not publish Ollama's port 11434, ComfyUI, Blender endpoints or the Windows host itself.

The public `/health` endpoint returns only the worker's service name and version. All operational endpoints, including `/tools`, `/jobs`, `/productions`, provider status, retries and MP4 downloads, continue to require the worker bearer token. CORS permits the production FrameForge dashboard origin. Use HTTPS for the tunnel URL; do not use a public quick tunnel for long-lived production pairing.

## Account ownership and removal

The credential table has one row per `neon_auth.user.id`, has row-level security enabled, and grants no table access to PUBLIC. API reads, replacements and deletes are scoped to the authenticated user's UUID. **Forget this PC** removes the encrypted account copy; the worker token file on the Windows PC is not rotated by this operation.

If `FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY` is rotated, previously stored credentials cannot be decrypted; pair the PC again to replace the saved credential. A deleted user automatically loses their credential row through the foreign-key cascade.

## Browser and local-network behavior

For same-PC access, the browser must grant FrameForge loopback/local-network access to contact `127.0.0.1`. For remote access, run the Cloudflare Tunnel on the PC and use `https://frameforge-worker.targetbud.com` as the worker URL. After updating the local repository, restart `worker/run-worker.ps1` so the worker loads the current CORS settings. The launcher and server merge required FrameForge dashboard origins with any custom `FRAMEFORGE_ALLOWED_ORIGINS` values; custom settings no longer accidentally remove the production dashboard origin. FrameForge accepts only that exact HTTPS tunnel hostname as a remote worker endpoint; loopback HTTP remains available for local development. The worker still validates its bearer token on every operational endpoint, and the tunnel exposes only port 8765. Automatic reconnection requires the user to be signed in, the PC and tunnel to be online, and the worker to be running. The URL is stored alongside the encrypted token, while the token remains encrypted at rest and in memory only in the browser.
