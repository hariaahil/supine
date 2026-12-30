# FrameForge local worker

The worker runs on the Windows production PC. It binds to `127.0.0.1` only; do not expose port 8765 to the internet or router. A bearer token is generated at first launch and stored in `%USERPROFILE%\\.frameforge\\worker.token`.

## Start

Install Blender, FFmpeg (including ffprobe), and a Piper voice model. Install Ollama and ComfyUI separately for later research/visual-generation adapters; they are detected but are not yet used by this first production path. Set the Piper model path before launching:

~~~powershell
$env:FRAMEFORGE_PIPER_MODEL = 'C:\\Models\\en_US-lessac-medium.onnx'
.\\run-worker.ps1
~~~

The script creates a Python virtual environment and installs the small API dependencies. Open `http://127.0.0.1:8765/health` to check the worker. After the first launch, read the bearer token from `%USERPROFILE%\\.frameforge\\worker.token`. Authenticated endpoints require `Authorization: Bearer <token>`.

## Model provider manager (first implementation)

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
- `GET /assets/stats` — local content-addressed cache statistics.
- `POST /jobs` — queue a local 3D aircraft production; JSON: `{"title":"How an airplane works","narration":"Optional narration text"}`.
- `GET /jobs` and `GET /jobs/{id}` — persistent job state and stage checkpoints.

Example chat request:

~~~json
{
  "messages": [{"role": "user", "content": "Explain how an aircraft wing generates lift in 3 sentences."}],
  "capability": "chat",
  "temperature": 0.3,
  "max_tokens": 300
}
~~~

## Current local production path

The first wired path creates a procedural aircraft scene in Blender, renders a vertical 1080x1920 animation, generates narration with Piper, muxes the MP4 with FFmpeg, and validates the output. It requires a downloaded Piper `.onnx` voice model configured with `FRAMEFORGE_PIPER_MODEL`. The current scene is an initial demonstrator, not a physically accurate engineering simulation. Blender project files and job outputs persist under `%USERPROFILE%\\.frameforge\\jobs`.

The content-addressed cache is active for the generated Blender project. Cache keys include the scene version, title, frame count and render resolution. Cached scene files are re-rendered into each job's own frame directory; the cache does not incorrectly reuse old render frames. Job state and per-stage checkpoints are persisted in SQLite. A failed job is marked failed with its error; it is not falsely reported as complete. Automatic retry/resume, full research/script automation, ComfyUI visual generation, Ollama orchestration and dashboard pairing remain follow-up work.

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
