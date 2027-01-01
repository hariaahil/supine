# AI Animation Studio

A React + TypeScript foundation for a ChatGPT-directed, human-editable 2D animation production platform.

## Current foundation
- Desktop-style editor shell with preview, media library, AI director panel and multi-track timeline.
- Shared typed project model for clips and tracks.
- Basic clip selection, clip nudging, add-track, undo and redo interactions.
- Clear boundary for future MCP-backed AI execution.

## Not implemented yet
- Live ChatGPT/MCP connection or actual AI command execution.
- Procedural asset creation, rigging, animation playback, audio generation or rendering.
- Real media import, persistent project storage, export or automated asset repair.

## Run locally

```bash
npm install
npm run dev
```

## Production roadmap
1. Persist the project model and add schema validation/versioned operations.
2. Implement media import and asset inspection/correction while preserving originals.
3. Build editable vector asset studio, character rigging and hybrid animation.
4. Implement MCP tools and connect ChatGPT to the same project command API.
5. Add preview composition, audio, render queue and MP4 export.
