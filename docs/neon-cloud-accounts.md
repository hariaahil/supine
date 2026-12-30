# FrameForge cloud accounts and credits

## Neon resources

- Project: `frameforge-studio`
- Database: `frameforge`
- PostgreSQL: 17
- Region: AWS Asia Pacific (Singapore)
- Branch: `main`
- Managed authentication: Neon Auth (Better Auth)
- Database schema: `frameforge`
- Migration: `database/migrations/0001_frameforge_wallet.sql`

The database is intentionally separate from the desktop worker's SQLite job store. Local Personal production does not use or spend cloud credits.

## Environment

Configure these on the web application server:

- `DATABASE_URL`: Neon pooled PostgreSQL connection string. Server-only secret; never prefix it with `NEXT_PUBLIC_`.
- `NEON_AUTH_BASE_URL`: Managed Auth URL for this branch.
- `NEON_AUTH_JWKS_URL`: JWKS URL for JWT validation.
- `NEON_AUTH_COOKIE_SECRET`: server-only random secret (32+ characters) used by Neon's Next.js session-cookie adapter.

Copy `.env.example` as a starting point. Never commit a real database URL, role password, JWT, or API key.

## Account and wallet behavior

The dashboard uses Managed Better Auth for email/password registration, sign-in, email verification, and sign-out. Auth requests pass through the same-origin Next.js `/api/auth/*` handler using Neon's Next.js adapter. This keeps session cookies on the FrameForge domain and avoids depending on third-party cookies.

After the user verifies their email and requests `GET /api/credits`, the server verifies the Neon JWT signature (EdDSA), issuer, audience, and UUID subject against the branch JWKS. It then confirms the Auth user is email-verified and invokes `frameforge.ensure_wallet`.

Wallet initialization is idempotent. It creates a wallet and writes exactly one 5,000-credit Free Cloud grant with a unique ledger key. Repeated requests cannot grant the allowance again.

## Billing boundaries

- The ledger and reservation/settlement/release SQL functions are implemented atomically and with request-level idempotency.
- The model-pricing table is intentionally empty. Do not add rates until a provider's current published input/output price is verified and recorded with its source URL and verification time.
- No model invocation is connected to the wallet in this stage. No paid provider is enabled and this stage does not charge for AI usage.
- Token settlement must use provider-reported usage, reserve first, settle actual usage, and release reservations on failed requests.
- Image, video, audio, and render costs need separate unit pricing; token rates must not be reused for those modalities.

## Current limitations

- The Next.js Auth proxy keeps the browser cookie same-origin; sign-up, sign-in, sign-out, session restoration and OTP verification still require browser-level end-to-end verification.
- The project currently uses the Neon shared email sender for development. Configure dedicated SMTP and complete the production auth checklist before public user onboarding.
- Vercel preview/development environment variables are configured separately from Production. Production deployment is not changed by this implementation.
- Run the worker regression suite locally on the Windows production PC before declaring local/cloud end-to-end integration complete.
