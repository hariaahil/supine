# Supine — AI Animation Studio

A browser-based, editable 2D animation workspace built with React, TypeScript and Vite. Production is served by the Cloudflare Worker `frameforge-studio` at **https://studio.targetbud.com/mcp**. The root URL permanently redirects to `/mcp`.

## Current working features

- Multi-track timeline with horizontally synchronized ruler and clip scrolling.
- Create scenes and tracks, select clips, edit names/timing, move and delete clips.
- Timeline duration changes clamp existing clips so they stay within the project.
- Undo/redo and keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Space to play/pause, Delete to remove the selected clip.
- Canvas-based preview with playback and scrubbing.
- Editable character transform keyframes and skeletal/facial animation channels.
- Rig-aware motion cycles, inverse kinematics and deterministic motion presets.
- Image import onto the character track.
- Project autosave and JSON import/export with imported image assets.
- Browser speech synthesis, WebM recording and local director commands.
- Supine Studio Hub with project, character, scene, storyboard, audio, render and QA workflows.

## Native 2D visual generation — initial implementation

### Goal

Turn story descriptions into production-usable visual assets and render those assets in the actual preview and WebM export. The system must not silently substitute primitive shapes when a requested generated asset is missing.

### Target workflow

1. **Story analysis:** identify characters, locations, props and the scenes/shots that need them.
2. **Character identity generation:** generate a character reference sheet and approved visual identity; preserve the reference across later views and pose generations.
3. **Environment generation:** generate scene backgrounds in the project's visual style and aspect ratio.
4. **Prop generation:** generate reusable isolated props where independent placement or movement is needed.
5. **Asset ingestion:** validate image type, dimensions and size; store durable image references and metadata in the project asset library.
6. **Scene binding:** attach generated assets to character views, scene backgrounds and prop instances.
7. **Rendering:** draw image assets in preview and export, preserving alpha, aspect ratio and camera transforms; keep rig animation available where compatible.
8. **QA:** report missing, failed or low-resolution assets and verify real frames from preview and WebM export.

### Architecture

- **Provider adapter:** a server-side interface isolates provider-specific request/response formats. Provider credentials remain in Cloudflare Worker secrets and are never shipped to the browser.
- **Generation API:** authenticated project-scoped endpoints create jobs, return status and accept completed asset metadata. Generation must be asynchronous and retry-safe.
- **Asset model:** assets carry stable IDs, category, prompt, provider/model, dimensions, MIME type, storage URL, generation status, reference IDs and version metadata.
- **Character identity:** reference-sheet and view URLs are stored on the character; generated views use the approved identity reference rather than regenerating from text alone.
- **Scene identity:** background assets are linked by scene ID; props can reference individual asset IDs.
- **Storage:** generated binaries need durable object storage; project JSON stores metadata and URLs, not large base64 image payloads. Browser local storage remains a compatibility path for manually imported images.
- **Renderer:** existing image drawing helpers are reused and extended. Placeholder geometry remains only as an explicit fallback for projects that have not supplied visual assets.

### Native generators now added to the codebase

- `generate_character_art`: creates deterministic SVG character artwork from character identity and costume palette, then attaches it to the character front view.
- `generate_scene_art`: creates an SVG scene environment from location, time of day and weather, then binds it as the scene background.
- `generate_prop_art`: creates reusable SVG prop artwork and attaches it to a scene prop.
- These are native procedural 2D generators: no provider API, image-generation credits or network calls are needed. They are not neural text-to-image models and do not promise photorealistic output.
- The tools are available through the Studio MCP registry; the Studio Hub has not yet received a dedicated visual-generation panel.

### Delivery phases

| Phase | Scope | Status |
|---|---|---|
| 1. Asset foundation | Typed metadata and renderer URL resolution | Implemented |
| 2. Native 2D generators | Character, environment and prop SVG generators plus MCP tools | Implemented in source; production deployment pending |
| 3. Studio UI | Dedicated visual asset controls and previews | Pending |
| 4. Higher-quality drawing systems | More detailed character construction, layers, materials, lighting and style controls | Pending |
| 5. Automatic pipeline | Story-to-asset planning, missing-asset generation and regeneration | Pending |
| 6. Production QA | Build/test, production deployment, preview/export parity and visual inspection | Pending |

### Quality and safety requirements

- Never report an asset as generated until a real provider result is stored and readable.
- Never expose provider credentials or call paid generation unexpectedly.
- Show provider/model, estimated cost where available, job status and failures.
- Support user review and regeneration; do not overwrite approved artwork silently.
- Preserve existing projects, animation keyframes, audio and WebM export behavior.
- Validate remote URLs, MIME types and image dimensions before rendering.
- Handle CORS and image loading failures visibly; do not silently display a blank canvas.
- Keep all project changes on GitHub `master` and verify the production deployment at https://studio.targetbud.com.

## Known product boundaries

The renderer is a Canvas 2D scene compositor that can draw generated SVG assets. The new native generators are deterministic procedural artwork, not neural image synthesis. Character artwork is currently a single front-view SVG and is not automatically deformable by the existing bone rig; production-grade deformation will require layered artwork or generated pose frames. The dedicated UI and automated story-to-assets workflow are still pending.

Generated images require a configured provider and may incur provider usage or credits. No provider credentials are stored in client code.

Imported images and project state currently use browser local storage, which is device/browser-specific and quota-limited. Keep regular project backups.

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
