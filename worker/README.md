# FrameForge local worker

The worker runs on the Windows production PC. It binds to `127.0.0.1` only; do not expose port 8765 to the internet or router. A bearer token is generated at first launch and stored in `%USERPROFILE%\\.frameforge\\worker.token`.

## Start

Install Blender, FFmpeg (including ffprobe), and a Piper voice model. Install Ollama and ComfyUI separately for later research/visual-generation adapters; they are detected but are not yet used by this first production path. Set the Piper model path before launching:

~~~powershell
$env:FRAMEFORGE_PIPER_MODEL = 'C:\\Models\\en_US-lessac-medium.onnx'
.\\run-worker.ps1
~~~

The script creates a Python virtual environment and installs the small API dependencies. Open `http://127.0.0.1:8765/health` to check the worker. After the first launch, read the bearer token from `%USERPROFILE%\\.frameforge\\worker.token`. Authenticated endpoints require `Authorization: Bearer <token>`.

## API

- `GET /health` — unauthenticated loopback health check.
- `GET /tools` — detect Blender, FFmpeg, ffprobe, Ollama and Piper.
- `GET /assets/stats` — local content-addressed cache statistics.
- `POST /jobs` — queue a local 3D aircraft production; JSON: `{"title":"How an airplane works","narration":"Optional narration text"}`.
- `GET /jobs` and `GET /jobs/{id}` — persistent job state and stage checkpoints.

## Current local production path

The first wired path creates a procedural aircraft scene in Blender, renders a vertical 1080x1920 animation, generates narration with Piper, muxes the MP4 with FFmpeg, and validates the output. It requires a downloaded Piper `.onnx` voice model configured with `FRAMEFORGE_PIPER_MODEL`. The current scene is an initial demonstrator, not a physically accurate engineering simulation. Blender project files and job outputs persist under `%USERPROFILE%\\.frameforge\\jobs`.

The content-addressed cache is active for the generated Blender project. Cache keys include the scene version, title, frame count and render resolution. Cached scene files are re-rendered into each job's own frame directory; the cache does not incorrectly reuse old render frames. Job state and per-stage checkpoints are persisted in SQLite. A failed job is marked failed with its error; it is not falsely reported as complete. Automatic retry/resume, full research/script automation, ComfyUI visual generation, Ollama orchestration and dashboard pairing remain follow-up work.

## Tests

~~~powershell
$env:PYTHONPATH = 'worker'
python -m unittest discover -s worker/tests -v
~~~
