# FrameForge Free Cloud production

## What this mode does

Free Cloud uses the Groq Free-plan API for the research and planning stages:

1. Browser-assisted research with source-linked notes.
2. Fact-check summary, including caveats and open questions.
3. Narration script.
4. Scene-by-scene storyboard.
5. Visual production plan with accuracy checks.

Projects and planning artifacts are persisted in the private `frameforge` Neon schema. The dashboard reads saved projects from the authenticated API. The provider key is server-only and is never returned to the browser.

## Provider and quota policy

The initial adapter uses Groq's OpenAI-compatible Chat Completions API with model `openai/gpt-oss-20b` and its built-in `browser_search` tool.

- Groq documents a Free plan with model-specific request and token limits. Limits can change and are shared by the provider account/organization.
- FrameForge applies an additional conservative cap of 60 model requests per day for the shared Groq key. Each production uses two requests.
- Provider 429 responses are reported; the application does not switch to a paid provider.
- `GROQ_API_KEY` is optional and must be configured as a secret on the `frameforge-studio` Cloudflare Worker for the hosted planner. Add it under Cloudflare Dashboard → Workers & Pages → frameforge-studio → Settings → Variables and Secrets. Never use a `NEXT_PUBLIC_` prefix and never commit the key.
- Do not switch the Groq account to a paid tier unless the user explicitly authorizes that change.

Official references:
- https://console.groq.com/docs/rate-limits
- https://console.groq.com/docs/tool-use/built-in-tools/browser-search
- https://console.groq.com/docs/quickstart

## Setup

1. Create a Groq Free-plan API key at https://console.groq.com/keys.
2. Add it to the Cloudflare Worker as the `GROQ_API_KEY` secret.
3. Confirm the latest branch has been deployed by Cloudflare Workers Builds.
4. Confirm `database/migrations/0003_free_cloud_production.sql` has been applied to the FrameForge Neon branch.
5. Sign in to the Cloudflare deployment and start a small test production. Confirm the job is saved and the research, script, storyboard and visual plan are returned.

Production requires the same server-side variable and migration before enabling the feature on the production domain.

## API

- `GET /api/production` — list the authenticated user's saved cloud projects and latest job artifacts.
- `POST /api/production` — create a project and run the research and planning stages.

The POST body contains `topic`, `aspectRatio` (`16:9`, `9:16`, or `1:1`), `duration`, and a client-generated `requestKey` for idempotency. Requests require the short-lived Neon Auth JWT in the Authorization bearer header.

## Credit handling

Groq Free-plan requests are not charged to the FrameForge wallet. The 5,000-credit welcome balance is not deducted by this adapter. No model pricing is seeded or invented. Future metered providers must use verified model-specific pricing and the existing reservation/settlement functions before they can charge credits.

## Explicit limitations

This is the Free Cloud **research and planning** adapter, not a hosted video renderer. It does not generate images, 3D geometry, voice audio or MP4 files. To produce the video, pair the dashboard with the Windows loopback worker using the Connect your PC panel. The worker renders each storyboard scene with Blender, creates narration with Piper, assembles the MP4 with FFmpeg, validates it with FFprobe, and returns the file to the browser using an authenticated local endpoint. The worker remains bound to 127.0.0.1 and is not exposed publicly.

The Groq planner is an optional hosted free-tier service and is not itself open-source infrastructure. The recommended **Automatic Production · Local AI** route uses local Ollama for planning and local Blender/Piper/FFmpeg for rendering, without calling Groq or another hosted LLM.

The model's source notes and fact-check summary are AI-assisted and must be reviewed for high-stakes engineering/scientific claims before publication. A cited source is evidence to inspect, not proof that every generated statement is correct.


## Local Automatic Production

The dashboard also offers **Automatic Production · Local AI** after the Windows worker is connected. This route does not call the Groq cloud API and does not require `GROQ_API_KEY`:

- DDGS (MIT) discovers public source pages from the local PC.
- Ollama runs the default `qwen2.5:7b` model locally; the model is Apache-2.0.
- The worker validates the resulting script, fact-check structure, storyboard and visual plan, then renders and validates the MP4 locally.
- No hosted model inference, cloud GPU or FrameForge wallet debit is used by this route.

The search library is open-source, but it queries external public metasearch backends. Its snippets are not complete source documents and must be checked at the supplied URLs. The PC needs internet access for source discovery and the model must be downloaded once. Install the model with `ollama pull qwen2.5:7b`.
