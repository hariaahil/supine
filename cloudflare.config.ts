import { bindings, defineConfig, defineWorker } from "cf/config";

const authBaseUrl =
  "https://ep-weathered-feather-brg5yn0k.neonauth.c-6.ap-southeast-1.aws.neon.tech/frameforge/auth";

// Set FRAMEFORGE_HYPERDRIVE_ID in .env.production.local before deploying.
// The placeholder allows CI to build the Worker without any database credentials.
const hyperdriveId =
  process.env.FRAMEFORGE_HYPERDRIVE_ID ?? "00000000000000000000000000000000";

export default defineConfig({
  worker: defineWorker({
    name: "frameforge-studio",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-30",
    observability: {
      enabled: true,
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      HYPERDRIVE: bindings.hyperdrive({ id: "2ebe1d49417d4de8b4940d29435d9d2f" }),
      NEON_AUTH_BASE_URL: bindings.text(authBaseUrl),
      NEON_AUTH_JWKS_URL: bindings.text(
        authBaseUrl + "/.well-known/jwks.json",
      ),
      NEON_AUTH_COOKIE_SECRET: bindings.secret(),
      FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY: bindings.secret(),
      GROQ_API_KEY: bindings.secret(),
    },
  }),
});
