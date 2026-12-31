# FrameForge local worker

The worker runs on the Windows production PC. It binds to `127.0.0.1` only; do not expose port 8765 to the internet or router. A bearer token is generated at first launch and stored in `%USERPROFILE%\\.frameforge\\worker.token`.

## Install or update on Windows

Your application source stays in GitHub. The Windows PC only needs the local production tools and this worker runtime. Open PowerShell and run this one-line installer:

~~~powershell
$installer = Join-Path $env:TEMP 'frameforge-install-worker.ps1'; Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/hariaahil/supine/feature/3d-video-creator-studio/worker/install-worker.ps1' -OutFile $installer; powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer
~~~

The installer downloads the worker from one pinned production commit, verifies that it is 0.4.5 or newer, backs up any previous worker code, installs its Python environment, starts it in a separate PowerShell window, and checks `/health`, the authenticated `/story-bibles` endpoint and the Live Studio event route. It refuses to stop an active render or an unidentified process on port 8765. Existing files in `%USERPROFILE%\\.frameforge` (jobs, MP4s, cache and worker token) and installed GPU applications are not deleted. The reusable Python environment is kept between updates.

After installation, the worker code is at `%USERPROFILE%\\.frameforge\\worker`. Keep the worker window open while producing videos. If using the Cloudflare Tunnel URL, keep the existing `cloudflared` tunnel running as well.

## One-click Windows worker update

From the FrameForge dashboard, open **PC & tools**, download **One-click worker update**, and double-click `Update-FrameForge-Worker.bat` on your Windows PC. No token copy/paste or manual PowerShell command is needed after the PC has been paired.

The launcher downloads the current `worker/install-worker.ps1` from the production branch and runs it. The installer resolves the latest branch commit, downloads and validates the worker in a temporary staging folder, refuses to stop a worker with queued/running jobs or an unidentified process, backs up the existing worker code, preserves the Python virtual environment and persistent data, then starts and verifies the updated worker. It checks the authenticated Story Bible API and Live Studio event route. The existing Cloudflare Tunnel can remain running; it continues forwarding to local port 8765.

The updater preserves jobs, MP4s, SQLite data, cache, worker token, Piper voice model and installed GPU applications. It does not expose the bearer token to the dashboard or the download. If the update is refused because a job is active, let the job finish and run the updater again. When the worker restarts, return to **PC & tools** and click **Reconnect saved PC** if it does not reconnect automatically.

## Start worker and Cloudflare Tunnel together

From the extracted repository root, run the combined launcher:

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\worker\start-frameforge.ps1"
~~~

The launcher verifies worker source version 0.4.5+, starts or reuses the local worker, checks that the canonical dashboard origin is allowed by CORS, restarts only a Cloudflare Tunnel connector whose command line uses the configured tunnel token file (default `%USERPROFILE%\.cloudflared\ai-token.txt`), and verifies that the public tunnel reports the same worker version and exposes the authenticated Story Bible and tools APIs. It does not stop a production job or kill unrelated processes. The worker and tunnel each run in their own PowerShell window; keep both open.

For local-only work without the tunnel, continue to use `run-worker.ps1` directly.


## Local asset library (worker 0.4.5+)

The dashboard's **Asset library** page manages user-imported files directly on the worker PC. By default, the library is stored in `%USERPROFILE%\\.frameforge\\library`, separate from the worker's SQLite databases, jobs, generated MP4s and content-addressed cache. The UI can change the library to another absolute local folder without moving or deleting existing worker data.

The worker creates `projects`, `assets/models`, `assets/images`, `assets/videos`, `assets/audio`, `renders`, `cache` and `backups` folders. Import Flow exports into `assets/videos`. Imports are streamed to disk, limited to 512 MiB per file, and do not overwrite existing files. The authenticated API rejects traversal and symlink paths. All endpoints are local-worker endpoints; no cloud object-storage account is involved.

See [docs/local-asset-library.md](../docs/local-asset-library.md) for the full endpoint contract and behavior. To run the tests:

~~~powershell
$env:PYTHONPATH = (Get-Location).Path
python -m unittest discover -s tests -v
~~~

## Start

For **Local Automatic Production**, install Ollama and pull the default Qwen2.5 7B model. The model runs only on this PC; its Ollama registry entry identifies the 7B Q4_K_M model as Apache-2.0 and approximately 4.7 GB. DDGS is an MIT-licensed Python metasearch library used for public web source discovery. Search results are excerpts, not proof; the plan labels them as requiring source review. The local automatic path does not call Groq or another hosted LLM.

~~~powershell
ollama pull qwen2.5:7b
~~~

Install Blender and FFmpeg (including ffprobe). The worker's `requirements.txt` now installs the open-source `piper-tts` CLI into its own virtual environment, and `run-worker.ps1` adds that environment's Scripts directory to PATH. You only need to download a Piper voice model and its adjacent `.onnx.json` configuration. Example English voice (review the individual voice model card/license before redistribution):

~~~powershell
New-Item -ItemType Directory -Force C:\\FrameForge\\voices | Out-Null
Invoke-WebRequest -Uri 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx' -OutFile 'C:\\FrameForge\\voices\\en_US-lessac-medium.onnx'
Invoke-WebRequest -Uri 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json' -OutFile 'C:\\FrameForge\\voices\\en_US-lessac-medium.onnx.json'
~~~

Set the Piper model path before launching:

~~~powershell
$env:FRAMEFORGE_PIPER_MODEL = 'C:\\FrameForge\\voices\\en_US-lessac-medium.onnx'
.\\run-worker.ps1
~~~

The script creates a Python virtual environment and installs the small API dependencies. Open `http://127.0.0.1:8765/health` to check the worker. After the first launch, read the bearer token from `%USERPROFILE%\\.frameforge\\worker.token`. Authenticated endpoints require `Authorization: Bearer <token>`.

## Optional hosted/local chat provider manager

FrameForge supports configurable OpenAI-compatible chat endpoints, including compatible hosted services and local servers. Providers are opt-in and are configured through the `FRAMEFORGE_PROVIDERS_JSON` environment variable. The worker never stores API keys in the JSON configuration; use an environment-variable name in `api_key_env`.

Example PowerShell configuration (replace model IDs with ones currently offered by your provider):

~~~powershell
$env:FRAMEFORGE_PROVIDERS_JSON = '[{"name":"groq","base_url":"https://api.groq.com/openai/v1","model":"YOUR_SUPPORTED_MODEL_ID","api_key_env":"GROQ_API_KEY","free_tier":true,"capabilities":["chat"],"priority":10},{"name":"ollama-local","base_url":"http://127.0.0.1:11434/v1","model":"YOUR_LOCAL_OLLAMA_MODEL","free_tier":true,"capabilities":["chat"],"priority":20}]'
$env:GROQ_API_KEY = 'put-your-key-in-this-environment-variable'
~~~

The `free_tier` field is an operator declaration, not live verification of a provider's plan or remaining quota. Check the provider's current terms and limits before enabling it. Providers marked `free_tier: false` are excluded unless `FRAMEFORGE_ALLOW_PAID=true` is explicitly set. No paid provider is enabled by default. A missing API key makes that provider ineligible.

Authenticated endpoints:

- `GET /providers` — provider names, models, capability flags and availability; never returns credentials.
- `POST /ai/chat` — OpenAI-compatible chat request; tries eligible providers in priority order and cools down a provider after failure.
- `GET /tools` — detect Blender, FFmpeg, ffprobe, Ollama and Piper.
- `POST /tools/test/{tool}` — run an authenticated, bounded diagnostic for one of `ollama`, `blender`, `piper`, `ffmpeg` or `ffprobe`. The tests perform actual local inference, a temporary Blender render, Piper speech synthesis, an FFmpeg MP4 encode or an FFprobe media inspection. Temporary test files are removed automatically. Ollama uses `FRAMEFORGE_OLLAMA_MODEL` (default `qwen2.5:7b`); Piper requires `FRAMEFORGE_PIPER_MODEL` to point to an installed voice model.
- `GET /movie-engine/status` — authenticated local ComfyUI/Wan 2.2 readiness, queue depth and GPU/VRAM status. See [Wan 2.2 local engine setup](../docs/wan22-local-engine.md). The adapter does not download weights or incur paid inference charges.
- Set `visual_engine` to `wan22` in a `/productions` or `/jobs` request to render each storyboard scene as a moving ComfyUI shot, then mux Piper narration with FFmpeg. The default remains `blender` for backward compatibility.
- The default local production length is `Story-determined (90 seconds minimum)`. Long-form storyboard capacity is configurable with `FRAMEFORGE_MAX_SCENES` (default 500; safety ceiling 2,000). Very long movies still need chunked screenplay planning beyond this first milestone.
- `GET /assets/stats` — local content-addressed cache statistics.
- `POST /jobs` — queue a local 3D aircraft production; JSON: `{"title":"How an airplane works","narration":"Optional narration text"}`.
- `GET /jobs` and `GET /jobs/{id}` — persistent job state, full saved plan and stage checkpoints.
- `GET /jobs/{id}/events?after=0&limit=100` — authenticated append-only production events with a monotonically increasing event ID. Pass the last received ID as `after` to resume without replaying the full stream. The dashboard polls this cursor-based feed every 1.2 seconds and shows live Ollama, Blender, Piper, FFmpeg and FFprobe activity. If the connection drops, it reconnects and resumes from the last received event ID.
- `GET /jobs/summary` — lightweight authenticated local-job status for dashboard polling; omits full plan payloads and local output paths.

Example chat request:

~~~json
{
  "messages": [{"role": "user", "content": "Explain how an aircraft wing generates lift in 3 sentences."}],
  "capability": "chat",
  "temperature": 0.3,
  "max_tokens": 300
}
~~~

## Narrative Director Mode

The local worker detects narrative productions such as the Ramayana and uses a narrative-specific research route instead of appending technical-explainer search terms. Research still uses public DDGS results; excerpts are evidence to review, not complete source texts.

For a Ramayana production, FrameForge creates a persistent story bible with a locked five-character principal cast (Rama, Sita, Lakshmana, Hanuman and Ravana), stable visual palettes, costumes, hair, signature props, continuity rules, chronology and current story state. The bible is stored in the worker's SQLite database and versioned as later clips continue the same story. The dashboard's **Story Continuity** selector lets a later production reuse a saved bible. New productions create a bible automatically when narrative mode is detected.

Narrative scenes retain character IDs, location, time of day and explicit continuity notes. Blender receives the same saved bible for every scene and renders deterministic, stylized procedural 3D character figures and recurring forest set dressing. This provides consistent illustrated character designs across scene cards.

Authenticated continuity endpoints:

- `GET /story-bibles` — list saved story bibles and their current location/next-scene summaries.
- `GET /story-bibles/{story_bible_id}` — retrieve a saved story bible.
- `POST /productions` accepts optional `story_bible_id` to continue a saved narrative.

**Current visual limitation:** these are stylized procedural 3D storyboard frames assembled into a video with the existing FFmpeg motion treatment. This stage does not yet include production-quality sculpted character meshes, facial performance, skeletal character animation, crowd simulation or fully animated action choreography. Character continuity is implemented in the stored story data and repeatable procedural scene designs; detailed rigging and animation remain a later stage. The chosen Ramayana appearance is a consistent production interpretation, not a claim that all traditions depict every character identically.

## Current local production path

The production dashboard can pair with this worker over the browser's permission-gated loopback connection. The worker remains bound to `127.0.0.1`; it is not exposed to the LAN or public internet. Only the dashboard origin listed in `FRAMEFORGE_ALLOWED_ORIGINS` is allowed by CORS.

### Local Automatic Production (no hosted LLM)

The dashboard's **Automatic Production · Local AI** button submits a job to `POST /productions`. The local worker then:

1. Searches public web results with the open-source DDGS library and stores the returned titles, URLs and excerpts.
2. Calls the local Ollama daemon at `127.0.0.1:11434` using `FRAMEFORGE_OLLAMA_MODEL` (default `qwen2.5:7b`). It does not route to hosted inference providers or use a paid fallback.
3. Validates the local JSON script/storyboard/visual plan and persists it into the worker job record.
4. Runs the Blender/Piper/FFmpeg/FFprobe pipeline and returns the MP4 through the authenticated local video route.

The web research provider is the internet's public metasearch backends accessed through DDGS; it is not a self-hosted search index. DDGS is open-source, but source sites/search backends remain external. Search excerpts are not complete evidence and must be reviewed at their linked URLs. If search fails or returns no results, the worker stops instead of fabricating citations.

The local planner validates the generated narration against the requested duration's word-count band. If the script is too short or too long, it asks Ollama to revise spoken lines only, preserving scene order, visual descriptions and the existing visual plan, with at most two correction attempts. It fails safely before rendering if the corrected script is still outside the required band.

The storyboard renderer accepts scene narration, visual descriptions, duration and aspect ratio. It creates a separate conceptual 3D composition for each storyboard scene in Blender, generates matching scene narration with Piper, assembles animated scene clips with FFmpeg, and validates the final MP4 with FFprobe. Output is saved under `%USERPROFILE%\\.frameforge\\jobs\\<job-id>\\` and is streamed through the authenticated `GET /jobs/{id}/video` route. The browser fetches the file with the worker bearer token and creates a temporary preview/download URL; the token is not placed in the video URL.

Every completed render must contain both video and audio streams, match the requested resolution, and pass FFprobe validation. Local planning enforces a narration word-count band for the requested duration, then the renderer measures actual Piper WAV durations and rejects audio or final MP4 durations outside the selected range. Short narration is not stretched with artificial silence. A job is marked completed only after those checks pass. The generated geometry is a reusable conceptual illustration, not a CFD, physics or engineering validation simulation. High-stakes engineering claims still require source and technical review.

### Dashboard pairing

1. Install Ollama, then run `ollama pull qwen2.5:7b`. Install Blender, FFmpeg (including FFprobe), Piper and a Piper voice model on the Windows PC. The 7B model download is several GB and is a one-time local download.
2. Set `FRAMEFORGE_PIPER_MODEL` to the full path of the voice `.onnx` model.
3. Run `worker/run-worker.ps1`. The API listens only on `http://127.0.0.1:8765`.
4. Copy the bearer token from `%USERPROFILE%\\.frameforge\\worker.token` into the dashboard's **Connect your PC** panel.
5. Connect the worker and confirm Ollama, Blender, Piper, FFmpeg and FFprobe are detected.
6. Choose **Automatic Production · Local AI** to research, plan and render from a topic without Groq. Or open an existing hosted plan and choose **Create MP4 on this PC**.
7. Keep the worker and browser tab running until the validated video appears. The dashboard can then play or download the MP4.

Chrome requires a user-granted Loopback Network Access permission when the HTTPS dashboard first contacts the local worker. Grant that permission to the FrameForge dashboard. This is a browser security control; it does not expose the worker publicly.

The hosted Groq planner remains an optional separate adapter. Use **Automatic Production · Local AI** to avoid hosted LLM inference; no Groq key is needed for that local route.

The content-addressed local asset cache remains available. Reusable generated assets can be cached by canonical generation settings; scene-image caching and automatic scene-level retry/resume are still follow-up work.

## Tests

~~~powershell
$env:PYTHONPATH = 'worker'
python -m unittest discover -s worker/tests -v
~~~


## Credit pricing foundation (not yet account billing)

FrameForge now has a model-specific token pricing calculator in
`frameforge.credit_pricing.CreditPricing`. Trusted server configuration
supplies separate input/output USD rates per million tokens for each provider
and model. The calculator uses decimal arithmetic and rounds a non-zero
fractional credit charge up to the next whole credit. Unknown model prices and
invalid token counts are rejected rather than treated as free.

The default conversion in the calculator is 1,000 FrameForge credits per USD;
this is an internal product conversion, not an exchange rate or a provider
price. Configure each provider/model rate from the provider's current published
pricing before using it. Example:

~~~python
from frameforge.credit_pricing import CreditPricing

pricing = CreditPricing.from_json('''{
  "credits_per_usd": 1000,
  "models": [
    {
      "provider": "example-provider",
      "model": "example-model",
      "input_usd_per_million": "0.50",
      "output_usd_per_million": "1.00"
    }
  ]
}''')

quote = pricing.quote_chat(
    provider="example-provider",
    model="example-model",
    input_tokens=1200,
    output_tokens=450
)
~~~

This is only the pricing calculation foundation. It does not yet grant the
5,000-credit Free Cloud allowance, authenticate cloud accounts, reserve or
deduct balances, or connect provider-reported usage to a durable shared cloud
ledger. Those operations must be implemented behind real account
authentication and a shared cloud database; the local worker's SQLite store
must not be used as a multi-user cloud wallet. Paid Cloud billing and Local
Personal mode must remain separate from the Free Cloud allowance.


## Live production control room and pipeline deletion

Worker version **0.4.8 or newer** is required for the complete live Pipeline screen.

- `GET /jobs/{job_id}/events` returns durable, cursor-based SQLite production events.
- `GET /jobs/{job_id}/artifacts` lists files created inside that production's private job folder.
- `GET /jobs/{job_id}/artifact?path=...` streams one owned artifact after path-containment validation.
- `GET /jobs/{job_id}/logs` returns bounded tails of the live-growing process log and Blender render log.
- The pipeline writes actual subprocess output from Ollama stage progress, Blender, Piper, FFmpeg and FFprobe into one job-local `process.log`. The dashboard polls this single log, the artifact list and the persisted event stream, and previews the newest generated image frame.

Deleting a local production uses authenticated `DELETE /jobs/{job_id}`. Only completed or failed jobs can be deleted; queued/running jobs return HTTP 409. Deletion removes that job's SQLite row, checkpoints, event history and private `jobs/{job_id}` files. A Story Bible is removed only if no remaining production references it. Cloud-linked local renders persist their source project ID in the job payload so dashboard deletion can remove both sides after a reload. Shared content-addressed cache files and unrelated Local Asset Library files are intentionally preserved because they may be reused by other productions. This endpoint never deletes the whole library or shared cache.


### Piper narration duration calibration (0.4.8)

The 2026-12-31 paper-airplane render measured 230 spoken words at 74.6 seconds (approximately 185 words/minute). The previous planner assumed 130 words/minute and accepted a script that the real Piper voice could not stretch to the requested 90-second minimum.

- Default planner rate is now 185 words/minute, calibrated from the actual worker output. Override with `FRAMEFORGE_PIPER_TARGET_WPM` (100–240) when changing voice model or speech settings.
- Planner minimum word counts include a 5% safety margin above the requested minimum duration.
- A local narration-duration preflight rejects an underlength supplied plan before Blender/Wan rendering begins.
- Retrying a job whose failure was caused by narration duration automatically re-runs local Ollama planning from the saved topic and story bible instead of blindly reusing the too-short script. Other failures continue to reuse the saved plan.
- The post-Piper FFprobe measurement remains authoritative; final audio and MP4 duration checks are retained.
- This avoids spending time rendering all scene images and clips for a narration that cannot meet the requested duration.


## Retry identity and production activity cleanup (0.4.9)

- Retrying a failed local production now reuses its existing job/project identity instead of creating a duplicate project entry.
- The retry resets status, progress, error, checkpoints and prior attempt events, and clears only that job's previous temporary/render output folder. The saved topic, production settings and Story Bible reference are retained.
- The Overview page includes **Delete production activities** after **Browse projects**. It removes older completed/failed local productions while preserving the most recently updated finished production and every active job.
- Shared content-addressed cache, unrelated Local Asset Library files and Story Bibles still referenced by another job are preserved.
- The cleanup API is authenticated and requires worker version 0.4.9 or newer.
