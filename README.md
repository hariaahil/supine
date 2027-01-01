# Supine — AI Animation Studio

A browser-based, human-editable 2D animation workspace built with React, TypeScript and Vite. Production is served as static assets by the Cloudflare Worker `frameforge-studio`.

## Working in the current build

- Multi-track timeline with selectable clips, scene creation, track creation, clip movement and clip deletion.
- Undo and redo for timeline/project edits.
- Canvas-based 9:16 preview with a playhead, playback controls and timeline scrubbing.
- Image asset import; imported images can be placed on the character track and are retained in the browser.
- Project autosave in browser storage.
- Project JSON export/import, including imported image assets.
- Browser speech synthesis for a basic voice-track readout.
- WebM preview recording through the browser MediaRecorder API.
- Local director commands for adding scenes/tracks, moving/deleting the selected clip, renaming the project, playback and inspection.
- Responsive editor layout for desktop and smaller screens.

## Important boundaries

This is a functional local 2D editor foundation, not yet a complete AI video production service. The director currently runs a small set of deterministic local commands; it is not connected to ChatGPT or an MCP server. The canvas renderer currently provides a basic scene composition and does not implement a full character rig, keyframe system, lip sync, physics, automated asset repair, multi-scene compositing or MP4 encoding. Browser WebM recording is a preview export, not a server render farm.

Imported image assets and projects are stored in browser local storage. Browser storage is device/browser-specific and has quota limits; export project backups regularly. The current project export is a JSON file containing the project and imported image data.

## Run locally

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## Cloudflare deployment

The repository is configured with `wrangler.jsonc` to publish the Vite `dist` directory as a Worker static-asset application. Cloudflare Workers Builds uses:

- Build: `npm install && npm run build`
- Deploy: `npx wrangler deploy`
- Branch: `master`

Production URL: https://studio.targetbud.com
