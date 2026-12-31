# Agent Instructions — FrameForge Studio

Before changing code, read [PROJECT.md](PROJECT.md), the relevant implementation, and the relevant docs. The project state file is the source of truth for architecture, deployment URLs, current branch and verified limitations.

## Repository discipline

- Repository: `hariaahil/supine`.
- Primary working branch: `feature/3d-video-creator-studio`.
- Inspect the current branch, working tree, recent commits and target files before editing. Preserve user changes; do not assume the feature branch and `master` are identical.
- Make focused changes. Do not replace working systems with mock implementations or duplicate existing services.
- Keep secrets out of source, logs, browser storage and Git. Use environment variables or the existing secure credential flow.
- Keep the local worker bound to loopback. Do not expose Ollama, ComfyUI or local file APIs directly to the public internet.
- User media and generated assets are local-PC storage only unless the user explicitly changes this requirement. Do not add R2/S3/cloud asset storage.
- Do not use paid generation or paid inference without explicit authorization.

## Product and engineering requirements

- Build the real autonomous production pipeline, not a visual demo.
- Persist production state, checkpoints, event history, assets and outputs. Make retries idempotent and regenerate only failed scenes where possible.
- Preserve research citations and distinguish verified facts from assumptions.
- Technical/engineering visuals must be accurate; decorative visuals are not evidence of simulation correctness.
- Keep the Production Director coordinating specialist work through shared state and explicit dependencies.
- Use Blender for deterministic geometry/animation where accuracy matters; use AI video as a supplementary visual engine when installed and verified.
- Use Piper/other configured local narration and FFmpeg/FFprobe for final assembly and validation.
- Preserve completed work and never claim a finished MP4 without checking the actual output.

## Deployment rules

- Canonical production dashboard: https://frameforge-studio.thari6262.workers.dev/
- Cloudflare Worker script: `frameforge-studio`.
- Do not deploy to Vercel.
- Do not trigger production deployment unless the user explicitly authorizes it.
- The current Cloudflare deployment workflow is manually dispatched and checks out `feature/3d-video-creator-studio`; inspect it before changing branch/deployment behavior.
- A Cloudflare version at 100% traffic does not prove it contains a particular Git commit. Require a commit-linked workflow/deployment record before claiming exact mapping.
- Keep local Windows worker updates distinct from Cloudflare dashboard deployment.

## Required verification loop

1. Inspect implementation, architecture and dependencies.
2. Define acceptance criteria.
3. Implement the smallest complete change.
4. Add/update automated tests.
5. Run relevant lint, build, security, worker unit and API tests.
6. Run TargetBud MCP browser checks against the production dashboard when UI or integration is affected: navigate, snapshot, inspect console errors and network requests.
7. Test the worker health endpoint and required APIs separately. A dashboard loading does not prove the worker is reachable.
8. Review diffs and verify no secrets or unrelated user changes are included.
9. Commit focused changes and report the actual commit SHA.
10. Report implemented, tested, integrated and deployed states separately, with limitations.

## Current known issue at 2026-12-31

TargetBud MCP verified the dashboard overview and `/assets` UI load. The Asset Library page requires local worker version 0.4.5 or newer. The configured worker tunnel health endpoint returned HTTP 502 during the latest test, so worker health and asset API end-to-end behavior are not verified. See the live verification section in PROJECT.md. Do not claim this issue is fixed until a 200 health response and successful authenticated library API checks are observed.
