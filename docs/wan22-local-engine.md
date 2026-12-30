# FrameForge Wan 2.2 local video engine

This is the first integration layer for the 90-second concept-video milestone. It connects the authenticated Windows worker to a local ComfyUI API instance and exposes real readiness information. It does not claim that Wan 2.2 is installed or that a movie has rendered.

## Safety and cost

- ComfyUI must run on the same PC and listen on `127.0.0.1:8188`.
- FrameForge rejects public and LAN ComfyUI URLs.
- Model weights and custom nodes are installed manually by the operator.
- FrameForge does not download model weights, call paid inference APIs, or incur cloud charges.
- The initial model registry entry is Wan 2.2 TI2V-5B; confirm the exact checkpoint and workflow licence before use.

## Setup

1. Install ComfyUI from its official repository: https://github.com/comfyanonymous/ComfyUI
2. Install a ComfyUI Wan 2.2 TI2V-5B workflow compatible with your installed ComfyUI version and checkpoint.
3. Export that workflow in **API format** (not the normal UI workflow format).
4. Save it locally, for example at `%USERPROFILE%\\.frameforge\\workflows\\wan22-ti2v-5b-api.json`.
5. Set these environment variables before starting the FrameForge worker:

~~~powershell
$env:FRAMEFORGE_COMFYUI_URL = 'http://127.0.0.1:8188'
$env:FRAMEFORGE_WAN22_WORKFLOW = "$env:USERPROFILE\\.frameforge\\workflows\\wan22-ti2v-5b-api.json"
~~~

The API workflow must use these exact placeholder strings in the appropriate node inputs:

- `__FRAMEFORGE_PROMPT__` — positive visual prompt
- `__FRAMEFORGE_NEGATIVE_PROMPT__` — negative visual prompt
- `__FRAMEFORGE_SEED__` — integer seed

The workflow's node graph, checkpoint selection, resolution, frame count, sampler and output format remain explicitly configured in the operator-provided workflow. This avoids guessing node IDs across changing custom-node versions. When `visual_engine` is set to `wan22` in a local production request, the worker submits each storyboard scene as a separate ComfyUI shot, waits for a video output, preserves the shot in the job directory, then muxes it with the scene's Piper narration using FFmpeg.

## Authenticated readiness endpoint

`GET /movie-engine/status` returns:

- Whether ComfyUI is reachable
- ComfyUI queue depth
- GPU device and VRAM statistics when provided by ComfyUI
- Wan 2.2 model registry metadata
- Whether the workflow environment variable is configured

The endpoint requires the worker bearer token. It does not expose the workflow path or workflow contents.

## Python API

`ComfyUIClient.queue_workflow(workflow, prompt, negative_prompt, seed)` submits a ComfyUI API-format workflow. `wait_for_outputs(prompt_id)` waits for generated media, and `download_output(item, destination)` safely retrieves a result into the job directory. The client accepts video, GIF and image outputs so compatible Wan workflows can be used.

## Long-form duration and shot capacity

The dashboard offers `Story-determined (90 seconds minimum)` as the default length. The planner currently targets about four minutes and validates a runtime window starting at 90 seconds. Longer productions are represented as multiple storyboard shots. The scene quota is configurable with `FRAMEFORGE_MAX_SCENES` (default 500; hard safety ceiling 2,000). This is a scalable foundation, not an unlimited-runtime guarantee; very long scripts still need chunked screenplay planning and scene-batch generation.

## Current milestone boundary

Implemented: loopback-only ComfyUI transport, API workflow loading, prompt/negative-prompt/seed placeholder replacement, queue submission, output polling and safe output retrieval, authenticated readiness endpoint, shot-by-shot Wan pipeline routing, retry-stable seeds, story-bible prompt conditioning, and FFmpeg narration muxing.

Not yet implemented or verified: Wan checkpoint installation, RTX 3060 benchmark, true reference-image conditioning between shots, audio-driven lip-sync, BGM composition, automated visual continuity QA, and a complete 90-second MP4. Those require a compatible workflow and actual Windows GPU validation.