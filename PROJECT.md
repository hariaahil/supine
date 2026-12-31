# FrameForge Studio — Project State and Handoff

Last verified: 2026-12-31 (UTC)
Repository: https://github.com/hariaahil/supine
Working branch: `feature/3d-video-creator-studio`
Production dashboard: https://frameforge-studio.thari6262.workers.dev/
Cloudflare Worker script: `frameforge-studio`

## Product goal

FrameForge is an autonomous video production studio. The intended pipeline is:

IDEA → RESEARCH → FACT-CHECK → SCRIPT → STORYBOARD → VISUAL PLAN → ASSETS → 3D / VIDEO → NARRATION → EDITING → QA → MP4.

The Production Director coordinates persistent production state and specialist capabilities. A dashboard button or animation is not evidence that a production stage is implemented. Report each capability as implemented, tested, integrated and deployed separately.

## Current architecture

- Web dashboard: Next.js / React / TypeScript, deployed as a Cloudflare Worker.
- Local production worker: Python FastAPI on the user's Windows PC, authenticated and bound to loopback; remote access is through the user's Cloudflare Tunnel.
- Local rendering: Blender, Piper, FFmpeg and FFprobe.
- Local planning: Ollama; DDGS public-web discovery is used for source discovery. Hosted research/planning is an optional separate path.
- Job state/checkpoints: local SQLite.
- Asset cache: content-addressed files with SQLite metadata and SHA-256 integrity checks.
- Local asset library: managed by the dashboard but stored on the paired Windows PC only. It is not Cloudflare R2, S3 or browser localStorage.
- Optional video engine: ComfyUI/Wan 2.2 adapter. Model weights, custom nodes, hardware performance and a complete Wan render must be verified on the user's PC before claiming it is operational.
- Cloud account/wallet foundation: Neon. It is not proof that paid generation or full usage metering is enabled.

## Local asset library

Default location: `%USERPROFILE%\.frameforge\library`.

Managed folders:
- `projects/`
- `assets/models/`
- `assets/images/`
- `assets/videos/`
- `assets/audio/`
- `renders/`
- `cache/`
- `backups/`

The dashboard can browse, create folders, import, rename, download and delete local files. Upload limit is 512 MiB per file. The local worker must be version 0.4.5 or newer for these routes. Changing the library root does not migrate existing files. See [docs/local-asset-library.md](docs/local-asset-library.md).

## Production deployment and branch mapping

- Canonical dashboard: https://frameforge-studio.thari6262.workers.dev/
- The Cloudflare script is `frameforge-studio`.
- On 2026-12-31, Cloudflare showed active version **111** (`568eba8c-eb6f-44ae-8963-e2a29c8925ce`) at **100% traffic**, deployment `e2166846-cb87-41ac-88d6-ebe922f922bd`.
- Cloudflare reported the deployment source as `cf_cli`. That metadata does not prove which Git commit was deployed.
- The current `.github/workflows/cloudflare-deploy.yml` is manually dispatched and checks out `feature/3d-video-creator-studio`. It is not an automatic deployment on every merge to `master`.
- Do not state that a Git commit is deployed unless the workflow/deployment metadata or a reproducible build/deploy record ties that commit to the live Worker.
- Do not trigger production deployment without explicit authorization.

## Live browser verification — 2026-12-31 via TargetBud MCP

Tested against the canonical dashboard:

1. `/` — loaded successfully; title was “FrameForge Studio — 3D Video Creator”; dashboard overview rendered; showed 3 saved projects and 0 active productions. No console errors were reported on the initial overview load.
2. `/assets` — loaded successfully; Asset library UI rendered and clearly stated assets remain on the PC, not cloud storage. The page displayed: “Update the PC worker to version 0.4.5 or newer … to enable the Asset library.” The UI route is deployed, but asset operations were not verified because the worker endpoint was unavailable.
3. `/settings/connections` — loaded; showed a saved/connecting local worker connection and the updater link.
4. `https://frameforge-worker.targetbud.com/health` — returned HTTP **502 Bad Gateway** at test time. This blocks verification of worker health and asset API integration. It may mean the local worker or Cloudflare Tunnel is offline; diagnose on the user's PC before concluding which.
5. No file was uploaded, renamed or deleted during browser testing. No production job was submitted.

### Current operational status

- Dashboard UI: live and browser-verified.
- Asset Library UI: live and browser-verified.
- Local worker tunnel health: failed (502 at last test).
- Asset API end-to-end: not verified; dashboard says worker 0.4.5+ is required.
- Local render pipeline on the user's PC: not verified in this test.
- Cloudflare deployment commit mapping: not verified.

## Next recovery steps

1. On the Windows PC, check that FrameForge Worker is running and that the Cloudflare Tunnel process is online.
2. Open the PC & tools page and use **Download worker updater**; run the downloaded updater on Windows. It is designed to preserve jobs, renders, cache, SQLite data, credentials and Piper assets.
3. Confirm the worker reports version 0.4.5 or newer and `/health` returns HTTP 200 through the configured tunnel.
4. Reload the dashboard, verify the worker connection, then test Asset Library listing and a harmless test-file upload/download/delete cycle.
5. Only after those checks, mark the local worker and asset integration as verified.

## Per-tool diagnostics — 2026-12-31 (branch implementation)

The `feature/3d-video-creator-studio` branch now includes independent real diagnostic buttons in **PC & tools** for Ollama, Blender, Piper, FFmpeg and FFprobe.

- Dashboard: each tool has its own **Test** button, in-progress state and timestamped pass/fail result with diagnostic detail.
- Worker API: authenticated `POST /tools/test/{tool}`; supported names are allow-listed.
- Ollama: checks the configured model is installed and sends a real local inference request to `127.0.0.1:11434`.
- Blender: launches headless Blender, creates a temporary scene and renders a temporary PNG.
- Piper: synthesizes a short temporary WAV using `FRAMEFORGE_PIPER_MODEL`.
- FFmpeg: encodes a temporary MP4 using a generated color source.
- FFprobe: inspects a temporary WAV generated with Python's standard library.
- All diagnostic artifacts are created in a temporary directory and removed after the test. No production job is started and no existing user media is changed.
- Worker version is bumped to 0.4.6. The Windows worker must be updated before the new diagnostic API is available.

**Verification status:** source changes and a focused worker unit-test file are committed to the feature branch. Automated tests, TypeScript lint/build, and the updated UI/worker integration have not yet been executed in the user's Windows environment. The existing deployed dashboard and worker have not been updated by these branch commits. Do not claim these controls are deployed or operational until the worker is updated and the dashboard deployment is separately authorized and verified.

## Test discipline

- Run web lint/build/security tests and worker unit/API tests after relevant changes.
- Use TargetBud MCP against the deployed dashboard for browser smoke tests; inspect page snapshots, console errors and relevant network requests.
- Test worker endpoints independently through the configured tunnel.
- Never create/delete user data as part of a smoke test without explicit approval.
- Preserve local files, credentials, jobs and existing project state.
- Report exact commands and results. If a test could not run, say why.


## Unified Pipeline control room — 2026-12-31 (branch implementation)

The feature branch now contains a consolidated Pipeline screen and local worker support for live production inspection.

- The Pipeline page lists saved cloud plans and local worker productions in one selectable workspace.
- A selected local production shows its progress/checkpoints, five tool activity cards (Ollama, Blender, Piper, FFmpeg, FFprobe), a preview of the newest generated image, owned artifact files with download actions, live-growing process logs and the persisted event stream.
- Worker version is **0.4.7**. The dashboard requires 0.4.7+ before enabling the complete live telemetry monitor.
- Local worker endpoints added: `GET /jobs/{id}/artifacts`, `GET /jobs/{id}/artifact?path=...`, `GET /jobs/{id}/logs`, and authenticated `DELETE /jobs/{id}`.
- All tool output is consolidated into one job-local `process.log`: Ollama stage messages plus live Blender, Piper, FFmpeg and FFprobe subprocess output. The dashboard polls the event, artifact and single-log endpoints.
- Local deletion is restricted to completed/failed jobs. It removes job database rows, checkpoints, events, and files under that job's own directory. It deletes a Story Bible only when no other production references it. Shared cache and unrelated Local Asset Library files are preserved.
- Cloud project deletion is user-authenticated and removes the cloud project and its associated cloud job records; active cloud jobs are protected. A cloud project ID is now stored in the local worker job payload when a PC render is started, so the cloud plan and its local render remain linked across dashboard reloads. Deleting either linked entry removes the associated cloud records and the finished/failed local job folder.

**Verification status:** code changes are committed on the feature branch. Python tests, TypeScript lint/build, API integration, Windows worker process telemetry, live visual preview, and browser interaction against the new deployment have not been run. The production Cloudflare dashboard and Windows worker have not been updated by these commits. No existing production data was deleted during implementation. Deployment remains subject to explicit authorization.


## Piper duration failure fix — 2026-12-31

Investigated the latest local paper-airplane run (08:58 AM). It stopped at 75% after Blender rendered 13/13 scene images and Piper/FFmpeg generated 13/13 scene voice tracks/clips. FFprobe-measured spoken audio totalled 74.6 seconds, below the requested 90-second minimum. This was a planner speech-rate mismatch, not a Blender or FFmpeg failure: the planner assumed 130 WPM while the configured Piper voice measured about 185 WPM (230 words / 74.6 seconds).

Branch fix:
- Default narration planning rate changed to 185 WPM, with `FRAMEFORGE_PIPER_TARGET_WPM` override (100–240).
- Planner minimum spoken word count now includes a 5% safety margin over the requested minimum duration.
- A local narration-duration preflight now rejects underlength supplied plans before Blender/Wan rendering.
- Retrying a job failed specifically by narration-duration validation now automatically sets `auto_plan` and regenerates the script with Ollama from the saved topic and story bible; unrelated failures continue to reuse the saved plan.
- Final measured Piper/FFprobe duration validation remains in place.
- Worker version bumped to 0.4.8.
- Tests updated for calibrated word-count targets and pre-render duration validation.

The failed job's generated scene files were preserved. This source fix is committed to the feature branch but is not deployed to the PC worker yet. Python tests and actual Piper re-run remain unverified.


Live verification on 2026-12-31: the connected PC worker health endpoint returned **0.4.7**, while the branch now contains **0.4.8**. The fix is therefore not active on the PC yet. No active production was restarted or modified. Automated tests and a real retry using the updated worker remain pending.


## Retry identity and production activity cleanup — 2026-12-31 (branch implementation)

- Failed local production retries now reset and reuse the same worker job ID, so retry attempts do not create another project/history entry.
- A retry clears only the failed attempt's status/progress/error, checkpoints, activity events and job-owned output folder. It preserves the topic, production settings and Story Bible reference, then starts the pipeline again under the same identity.
- Added authenticated `DELETE /jobs/cleanup/older`, which removes older completed/failed productions and keeps the most recently updated finished production. Active jobs are always protected.
- Added **Delete production activities** immediately after **Browse projects** on the Overview page. It is enabled only when the connected PC worker is version 0.4.9 or newer.
- Worker version bumped to 0.4.9. Shared asset cache and unrelated Asset Library files are not touched; Story Bibles are removed only when no remaining production references them.
- Added unit tests for same-ID retry/reset and cleanup preserving the latest and active productions.

**Verification:** source changes are committed to the feature branch. Automated Python tests, TypeScript checks, UI browser testing, Windows worker update and live cleanup API verification have not yet been run. The deployed dashboard and connected PC worker have not been updated by these commits.


## Static slideshow root-cause and animated Blender renderer — 2026-12-31

A completed PC production, **How a Simple Paper Airplane Flies** (job `e52a52e2-bbaf-498d-943d-6806ce6b21d0`), was inspected through the authenticated worker APIs. The MP4 passed media validation (141.18 seconds, 1280×720, 24 fps, video and audio), but the visual result was not acceptable.

Verified root cause:
- Blender generated 13 PNG scene stills.
- FFmpeg used `-loop 1` on each PNG and added its scene narration.
- Six sampled scene posters showed the same aircraft schematic with changing text; the scene's storyboard `motion` and `camera` fields were not animated in Blender.
- Therefore, the valid MP4 was effectively a narrated slideshow, not a 3D animated production.

Branch correction:
- Added dedicated paper-airplane and cambered-airfoil procedural models.
- Added Blender subject-rig and camera keyframes driven by the scene motion description.
- Blender now renders a poster PNG plus an H.264 MP4 for each scene.
- FFmpeg now synchronizes narration with the animated source video and FFprobe validates each Blender shot. The static-image loop path was removed.
- Added tests for the new scene categories, video-path payload and embedded Blender animation output.

**Verification status:** worker tests passed on commit `b8bbd7ca379cb0aa5e1bbf23b84032a8f49351c0`. Follow-up centering/pivot changes are in later commits and their CI run is pending. This implementation has not yet been executed in Blender on the user's Windows PC. The PC still reports worker **0.4.9**, so it cannot run this code until the worker is updated. No PC update or production deployment has been performed.


- Worker version target for this animation renderer is **0.5.0**. The connected Windows PC was last observed on **0.4.9**; the updated renderer cannot be exercised there until the worker updater is run.
