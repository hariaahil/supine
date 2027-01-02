# Supine — AI Animation Studio

A browser-based, editable 2D animation workspace built with React, TypeScript and Vite. Production is served by the Cloudflare Worker `frameforge-studio` at **https://studio.targetbud.com/mcp**. The root URL permanently redirects to `/mcp`.

## Current working features

- Multi-track timeline with horizontally synchronized ruler and clip scrolling.
- Create scenes and tracks, select clips, edit names/timing, move and delete clips.
- Timeline duration changes clamp existing clips so they stay within the project.
- Undo/redo and keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Space to play/pause, Delete to remove the selected clip.
- Canvas-based 9:16 preview with playback and scrubbing.
- Editable character transform keyframes for position, scale, rotation and opacity, with interpolation during playback.
- Skeletal animation tracks for individual arms, forearms, hands, thighs, shins, feet, torso, neck and head, with eased angle interpolation.
- Facial animation channels for blinking, eye direction, brows, mouth shape, jaw movement and visemes, including dialogue-driven lip-sync.
- Rig-aware motion cycles for walking, running, jumping, talking, listening, laughing, crying, dancing, waving, pointing and surprise.
- Two-bone inverse-kinematics solver for reachable hand and foot targets.
- Six deterministic no-AI motion presets (idle, bounce, walk, enter, exit and pulse) that generate editable keyframes for character clips.
- Keyframe validation on project import, while retaining compatibility with older projects that have no keyframes.
- Image import onto the character track, including automatic creation of that track if missing.
- Project autosave in browser storage, plus JSON import/export with imported image assets.
- Browser speech synthesis for a basic voice-track readout.
- WebM preview recording at 24 FPS using the browser MediaRecorder API.
- Local director commands for a limited set of editing operations.
- Responsive editor layout.

## Known product boundaries

This is a functional local 2D editor foundation, not yet a complete AI video production service. The director currently runs deterministic local commands and motion presets; it is not connected to ChatGPT or an MCP server. The canvas renderer is a basic scene composition with 2D transform keyframes, not yet a complete production-grade character authoring suite, physics system, asset repair pipeline or multi-scene compositor. Imported flat raster images remain rigid; articulated motion currently applies to the built-in procedural character renderer and editable rig keyframes. Browser WebM recording is a preview export, not a server render farm or MP4 encoder.

Imported images and project state are stored in browser local storage, which is device/browser-specific and quota-limited. Keep regular project backups. To avoid common storage failures, image imports are limited to 1 MB per file and 2.5 MB per import batch.

## Dependency security

Direct dependencies are pinned to the versions verified by the Cloudflare build. The build runs `npm audit --audit-level=high` before type-checking and tests. npm overrides keep Wrangler's transitive `sharp` and `ws` dependencies on patched releases; review these overrides whenever Wrangler is upgraded.

## Development

```bash
npm install
npm run dev
```

Production verification runs TypeScript, Vitest and Vite:

```bash
npm run build
```

## Cloudflare deployment

Cloudflare Workers Builds uses:

- Build: `npm install && npm run build`
- Deploy: `npx wrangler deploy`
- Branch: `master`

Production: https://studio.targetbud.com
