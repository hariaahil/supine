# FrameForge on Cloudflare Workers

This migration runs the Next.js App Router application through Cloudflare's `vinext` adapter and the Cloudflare Workers Vite plugin. It keeps Neon PostgreSQL/Auth and the existing Windows local rendering worker. The existing Vercel Production URL and DNS are not changed by this setup.

## Current deployment topology

- Dashboard and server routes: Cloudflare Worker `frameforge-studio`.
- Initial hostname: `https://frameforge-studio.thari6262.workers.dev`.
- Database: existing Neon project `super-dust-71459427`, database `frameforge`, main branch.
- Database connection: Cloudflare Hyperdrive binding `HYPERDRIVE`, using `pg` 8.23.1.
- Auth: existing Neon Auth project; the Cloudflare Worker gets the same auth base URL and JWKS URL.
- Local rendering: existing Windows loopback worker on `127.0.0.1:8765`. It is not moved to the cloud.

## 1. Create a Hyperdrive configuration for Neon

Do not paste a Neon database password into GitHub, source files, chat, or a build log.

1. Open the Cloudflare Dashboard for this account and go to **Workers & Pages → Hyperdrive**.
2. Choose **Create Configuration** and name it `frameforge-neon`.
3. In the Neon Dashboard, open project `super-dust-71459427` and select the `frameforge` database on the main branch.
4. In Neon **Connection Details**, use the direct (unpooled) PostgreSQL connection option. Cloudflare Hyperdrive supplies the connection pool; do not give Hyperdrive the Neon pooled endpoint.
5. **Use the same application database role currently used by the existing Vercel `DATABASE_URL`.** The current `frameforge` tables have RLS enabled but no PostgreSQL policies. A newly-created ordinary `read_write` role will be denied access. This initial migration therefore needs the existing application's RLS-bypass role. Do not paste its connection string or password into GitHub, source files, chat or build logs; enter it directly into Cloudflare's Hyperdrive form. A later security-hardening task should introduce a dedicated database role and explicit row-level policies.
6. Disable SQL query caching because FrameForge performs wallet, job and credential writes and needs read-after-write consistency. Use an origin connection limit of 5 initially.
7. Save the configuration and copy its Hyperdrive ID.

The application config reads the ID from the build variable `FRAMEFORGE_HYPERDRIVE_ID`. The ID is not a password.

## 2. Add GitHub Actions deployment settings

In GitHub, open the repository settings:

**Settings → Secrets and variables → Actions**

Add repository variables:

- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID for the account that owns the `thari6262` Workers subdomain.
- `FRAMEFORGE_HYPERDRIVE_ID`: the Hyperdrive ID created in step 1.

Add repository secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with permission to edit/deploy Workers Scripts and read the account's Workers resources.
- `NEON_AUTH_COOKIE_SECRET`: a new random secret with at least 32 characters. Cloudflare uses a separate cookie signing secret; users will sign in again on the new hostname.
- `FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY`: a base64-encoded 32-byte key. This key encrypts per-user PC worker credentials stored in Neon.

Generate the two application secrets locally in PowerShell. Keep the values private and paste them directly into the GitHub Secrets form:

~~~powershell
# 32 random bytes, base64-encoded for AES-256-GCM key derivation
[byte[]]$keyBytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($keyBytes)
$credentialKey = [Convert]::ToBase64String($keyBytes)

# 48 random bytes for the Neon Auth cookie signing secret
[byte[]]$cookieBytes = New-Object byte[] 48
[System.Security.Cryptography.RandomNumberGenerator]::Fill($cookieBytes)
$cookieSecret = [Convert]::ToBase64String($cookieBytes)

Write-Host "Copy each value directly into its GitHub Actions Secret. Do not send either value in chat."
$credentialKey | Set-Clipboard
Write-Host "FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY is on the clipboard."
$cookieSecret | Set-Clipboard
Write-Host "NEON_AUTH_COOKIE_SECRET is on the clipboard."
~~~

The two clipboard operations are sequential: paste the first value into its GitHub secret field before copying the second value.

The Neon `local_worker_credentials` table currently has zero rows, so a new Cloudflare encryption key does not strand any previously saved PC credentials. After the first Cloudflare pairing, keep the key stable.

## 3. Run the Cloudflare deployment

After the GitHub variables and secrets above exist:

1. Open the repository's **Actions** tab.
2. Select **Deploy FrameForge to Cloudflare Workers**.
3. Choose **Run workflow** on `feature/3d-video-creator-studio`.
4. Wait for the deploy job to finish.

The workflow builds with `cf` and deploys to the existing `workers.dev` subdomain. It does not change a custom domain or Vercel Production.

## 4. Verify the deployment

Open:

- `https://frameforge-studio.thari6262.workers.dev/api/health` — expected `{ "ok": true, "service": "frameforge", "database": "connected" }`.
- `https://frameforge-studio.thari6262.workers.dev` — dashboard should load.

Then add the workers.dev origin to Neon Auth trusted origins. Keep all existing Vercel origins until the Cloudflare sign-in test succeeds.

Test in order: sign in, list projects, load credits, save and retrieve PC credentials, connect the local worker, submit Local Automatic Production, and play/download a validated MP4. A healthy landing page alone is not a migration sign-off.

## 5. Local worker CORS

`worker/run-worker.ps1` now includes the `workers.dev` origin. After updating your local repository, restart the worker so its CORS allowlist includes the Cloudflare hostname. The worker remains bound to loopback and must not be exposed to the LAN or public internet.

## Rollback

Until all the checks above pass, keep Vercel Production and its domain unchanged. A failed Cloudflare preview can be fixed or removed without changing the existing Vercel site or Neon data. Only after verification should a custom domain be connected to the Cloudflare Worker.
