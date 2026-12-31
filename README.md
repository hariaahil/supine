# FrameForge Studio — 3D Video Creator

Independent workspace for planning realistic 3D educational and engineering videos.

## Current status

- Responsive production dashboard, saved plans and local worker pairing: implemented.
- Persistent local asset-cache foundation: implemented in `worker/frameforge/asset_cache.py`.
- Cache metadata and integrity checks: SQLite + SHA-256.
- Optional hosted research and planning API: implemented behind a server-side Groq Free-plan key; it is not required for Local Automatic Production.
- Storyboard-driven local MP4 rendering: implemented in the Windows worker using Blender, Piper, FFmpeg and FFprobe.
- The hosted dashboard pairs with the worker through a permission-gated loopback connection; video rendering does not require paid cloud compute.
- Local Automatic Production: DDGS source discovery + local Ollama planning + Blender + Piper + FFmpeg + FFprobe, with no hosted LLM inference.

## Local asset storage

The web dashboard includes a local-only Asset library for importing, browsing, renaming, downloading and deleting files on the paired Windows PC. Its default location is `%USERPROFILE%\\.frameforge\\library`; users can choose another absolute local folder from the dashboard. File bytes are never sent to cloud object storage or kept in browser localStorage. See [docs/local-asset-library.md](docs/local-asset-library.md) for the folder structure, API and safety limits.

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

## Local-first production adapters

- Blender: storyboard-driven conceptual 3D scene rendering.
- Piper: local scene-by-scene text-to-speech.
- FFmpeg / FFprobe: MP4 assembly and stream/duration/resolution validation.
- Ollama + Qwen2.5 7B (Apache-2.0): local research synthesis, scripts and storyboards. The local planner checks narration length against the selected video duration.
- ComfyUI: optional image/video generation workflows, not required for the current MP4 render path.

See [worker/README.md](worker/README.md) for setup. DDGS uses public internet metasearch backends, so source discovery requires internet access; search snippets must be checked against source pages. Local planning and rendering do not use hosted LLM or paid cloud compute.


## Neon cloud accounts and credit wallet

The cloud account database is a dedicated Neon PostgreSQL project. Its migration is in `database/migrations/0001_frameforge_wallet.sql`; setup notes are in [docs/neon-cloud-accounts.md](docs/neon-cloud-accounts.md).

- Managed Better Auth handles email/password sign-up, email OTP verification, sessions and sign-out.
- The first authenticated `GET /api/credits` after email verification creates a wallet and grants 5,000 Free Cloud credits exactly once.
- Credit ledger and usage reservation/settlement/release operations are atomic and idempotent.
- Model pricing is not seeded. Each current provider/model price must be verified and sourced before enabling billing.
- The existing local worker and SQLite job store remain local-only and do not consume cloud wallet credits.

This is the account/wallet foundation, not yet a complete paid billing or model-usage metering integration. No paid provider is enabled by this migration.


## Free Cloud production

The dashboard now connects to an authenticated, persistent cloud planning API. It uses Groq's free-plan `openai/gpt-oss-20b` model with built-in browser search to prepare source-linked research notes, a fact-check summary, narration script, storyboard and visual plan. Configure the server-only `GROQ_API_KEY` and apply `database/migrations/0003_free_cloud_production.sql` before using it. Free-tier requests do not deduct the FrameForge wallet, and there is no paid fallback. See [docs/free-cloud-production.md](docs/free-cloud-production.md) for setup and limitations.

## Production dashboard and current verification

Production dashboard: https://frameforge-studio.thari6262.workers.dev/

Read [PROJECT.md](PROJECT.md) for the current architecture, branch/deployment mapping, TargetBud browser verification and outstanding recovery steps. Read [AGENTS.md](AGENTS.md) before making repository changes.

TargetBud MCP verified that the production dashboard overview and Asset Library route load. The Asset Library currently reports that the local Windows worker must be version 0.4.5 or newer. During the same verification, `https://frameforge-worker.targetbud.com/health` returned HTTP 502, so worker health and end-to-end asset operations are not currently verified. The dashboard being live does not prove the paired local worker or its tunnel is online.

The Cloudflare deployment workflow is currently manual and checks out `feature/3d-video-creator-studio`. Cloudflare's active Worker version/traffic record is not, by itself, proof of the exact Git commit deployed. Do not claim a commit-to-deployment mapping without an explicit build/deployment record.
