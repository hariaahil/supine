# FrameForge Studio — 3D Video Creator

Independent workspace for planning realistic 3D educational and engineering videos.

## Current status

- Responsive production dashboard and brief form: implemented.
- Persistent local asset-cache foundation: implemented in `worker/frameforge/asset_cache.py`.
- Cache metadata and integrity checks: SQLite + SHA-256.
- Free Cloud research and planning API: implemented behind a server-side Groq Free-plan key; see [Free Cloud setup](docs/free-cloud-production.md).\n- Cloud MP4 rendering, hosted image/video generation and cloud narration: not implemented; final rendering still requires the separate local Blender/Piper/FFmpeg worker. The dashboard does not claim that videos have been rendered.

## Local asset storage

Reusable assets belong on the local worker PC, not in browser localStorage. By default, FrameForge stores them under `~/.frameforge/assets` with metadata in `~/.frameforge/asset-cache.sqlite3`. Set `FRAMEFORGE_DATA_DIR` to move the complete store to another drive, for example a dedicated folder on the 1TB SSD.

Assets are keyed by their type and canonical generation settings. A later production with the same model, prompt, seed, dimensions and workflow settings can reuse the cached file instead of generating it again. Checksums prevent damaged files from being silently reused.

See [worker/README.md](worker/README.md) for the cache API and test command.

## Run the web dashboard locally

Requires Node.js 20+.

~~~bash
npm install
npm run dev
~~~

Open http://localhost:3000.

## Planned local-first production adapters

- Blender: procedural 3D scene creation and rendering.
- ComfyUI: optional image/video generation workflows.
- Ollama: local language model for planning and scripts; research claims still need source verification.
- Piper: local text-to-speech.
- FFmpeg: final video, narration, captions and audio assembly.

These tools have separate hardware, model-license and setup requirements. No paid hosted API is assumed to be free.


## Neon cloud accounts and credit wallet

The cloud account database is a dedicated Neon PostgreSQL project. Its migration is in `database/migrations/0001_frameforge_wallet.sql`; setup notes are in [docs/neon-cloud-accounts.md](docs/neon-cloud-accounts.md).

- Managed Better Auth handles email/password sign-up, email OTP verification, sessions and sign-out.
- The first authenticated `GET /api/credits` after email verification creates a wallet and grants 5,000 Free Cloud credits exactly once.
- Credit ledger and usage reservation/settlement/release operations are atomic and idempotent.
- Model pricing is not seeded. Each current provider/model price must be verified and sourced before enabling billing.
- The existing local worker and SQLite job store remain local-only and do not consume cloud wallet credits.

This is the account/wallet foundation, not yet a complete paid billing or model-usage metering integration. No paid provider is enabled by this migration.
\n\n## Free Cloud production\n\nThe dashboard now connects to an authenticated, persistent cloud planning API. It uses Groq's free-plan `openai/gpt-oss-20b` model with built-in browser search to prepare source-linked research notes, a fact-check summary, narration script, storyboard and visual plan. Configure the server-only `GROQ_API_KEY` and apply `database/migrations/0003_free_cloud_production.sql` before using it. Free-tier requests do not deduct the FrameForge wallet, and there is no paid fallback. See [docs/free-cloud-production.md](docs/free-cloud-production.md) for setup and limitations.\n