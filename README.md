# FrameForge Studio — 3D Video Creator

Independent web workspace for planning realistic 3D educational and engineering videos. This first milestone provides a responsive production dashboard and a local production-brief queue.

## Current status

- Responsive dashboard and production brief form: implemented.
- Sample project list and in-browser queue interactions: implemented (refresh resets sample/local state).
- Research, script generation, Blender/ComfyUI orchestration, TTS, FFmpeg rendering, persistent jobs and downloadable MP4s: not connected yet. The interface does not claim that videos have been rendered.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Planned local-first production adapters

- Blender: procedural 3D scene creation and rendering.
- ComfyUI: optional image/video generation workflows.
- Ollama: local language model for research synthesis and scripts (research citations still need external source verification).
- Piper: local text-to-speech where supported by the chosen voice/model.
- FFmpeg: final video, narration, captions and audio assembly.

These tools have separate hardware, model-license and setup requirements. No paid hosted API is assumed to be free.