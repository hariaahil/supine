# FrameForge Studio — AI-Directed Traditional 2D Animation Production Plan

**Status:** Proposed production roadmap  
**Date:** 2 January 2027  
**Project:** FrameForge Studio / Supine Studio

## 1. Vision

Build FrameForge Studio as an AI-directed 2D animation production environment that follows the proven workflow of traditional animation studios.

The goal is not to depend on external image-generation models or stitch generated images into a video. FrameForge must create its own artwork from precise visual specifications using an in-house procedural drawing and reconstruction engine. The goal is to reproduce the work traditionally performed by writers, directors, storyboard artists, character designers, layout artists, key animators, in-betweeners, cleanup artists, background painters, compositors and editors—with ChatGPT coordinating production inside the Studio.

The user should watch production happen on a live, editable timeline. ChatGPT should inspect the same production, make edits through Studio MCP, review actual rendered frames and iterate until the agreed quality bar is met.

The target is original, broadcast-quality 2D animation with professional character acting, consistent designs, fluid movement, strong backgrounds and polished compositing. “Cartoon Network quality” is a quality ambition, not a request to copy protected characters or an exact show style.

## 2. Core principle

**ChatGPT-directed visual reconstruction—not external image generation—is the artwork pipeline.**

ChatGPT defines the intended visual and converts it into a precise, structured drawing specification. FrameForge interprets that specification and constructs editable artwork with its own geometry, vector-path, material, shading, texture, layer-compositing and pixel-rendering systems. The engine must not require an external image-generation model or image-generation API. Artwork then enters a structured animation pipeline using traditional 2D principles:

- Model sheets and character turnarounds
- Storyboards and animatics
- Layout and staging
- Key poses and breakdowns
- In-between drawings
- Cleanup and consistency checks
- Background and foreground layers
- Camera moves and compositing
- Dialogue, lip-sync, music and sound effects
- Final edit and quality control

Where a reconstruction is inaccurate, ChatGPT inspects the rendered result and issues targeted corrections to the underlying geometry, paths, proportions, colours, layers and rendering parameters. Use reusable rigs, vector/raster layers and editable corrections rather than accepting defective frames.

## 3. Three-part architecture

### 3.1 AI Director — ChatGPT

ChatGPT acts as the virtual director and production-team coordinator.

Responsibilities:
- Interpret the story and creative brief.
- Create screenplay, scene breakdowns and shot lists.
- Define acting, staging, screen direction, camera framing and timing.
- Specify character actions, expressions, gestures and dialogue.
- Direct procedural artwork reconstruction and reuse approved character references.
- Create and revise animation instructions.
- Inspect actual rendered frames and contact sheets.
- Identify continuity, anatomy, drawing, timing and compositing defects.
- Send precise corrections through Studio MCP.
- Approve or reject shots against defined quality gates.

ChatGPT must work from structured project data and actual rendered outputs. It must not claim to have inspected frames that Studio has not returned.

### 3.2 Animation Production Engine

The engine performs the production operations directed by ChatGPT.

Core responsibilities:
- FVIL (FrameForge Visual Instruction Language) parsing and validation
- Visual reconstruction from structured drawing specifications
- Geometry, vector paths, shapes, strokes, fills, gradients, shading and texture generation
- Layered artwork construction and compositing
- Asset registration, versioning and reuse
- Character rigs and layered artwork
- Pose and keyframe authoring
- Breakdown and in-between generation
- Timing, spacing and animation curves
- Facial expressions and mouth shapes
- Body mechanics and secondary motion
- Background and prop placement
- Camera movement and scene layout
- Cleanup and compositing
- Frame rendering and audio/video export

The engine must preserve editable source data. A final video alone is not a sufficient production artifact.

### 3.3 Live Studio Editor

The Studio is the visual production workspace for both the user and ChatGPT.

It should provide:
- Live preview of the current scene
- Editable multi-track timeline
- Frame-accurate scrubbing and playback
- Keyframe and curve editing
- Character, prop and background layers
- Scene and shot navigation
- Asset browser and character library
- Render queue and progress
- Frame/contact-sheet inspection
- Revision history and undo/redo
- Visible AI activity and production decisions

The user and ChatGPT should operate on the same underlying project state. Changes made by either should become visible in the editor without manual reconstruction.

## 4. Traditional production workflow, AI-operated

### Stage 1 — Story development and storyboard

**Traditional roles:** Writer, director and storyboard artist.

AI responsibilities:
1. Read the brief and define the story.
2. Write the screenplay and dialogue.
3. Divide the story into scenes and shots.
4. Define shot duration, framing, camera angle and screen direction.
5. Construct storyboard panels from ChatGPT's layout and drawing specifications using the Visual Reconstruction Engine.
6. Review continuity and revise the sequence.

**Studio outputs:** Script, scene list, shot list, storyboard assets and storyboard timeline.

**Quality gate:** The story is visually understandable, staging is clear, and the sequence fits the intended duration.

### Stage 2 — Character and prop design

**Traditional role:** Character designer and model-sheet artist.

AI responsibilities:
1. Define a primary character design as precise visual and geometric constraints.
2. Construct front, side, three-quarter and back views from the same approved design specification.
3. Define proportions, silhouette, costume and colour palette as reusable FVIL constraints.
4. Create expression sheets and mouth shapes.
5. Construct pose references and hand references from reusable geometry and design rules.
6. Establish approved design rules for consistency.
7. Construct reusable props and secondary assets with the same procedural drawing system.

**Studio outputs:** Character model sheets, expression library, pose references, layered character assets and prop library.

**Quality gate:** Characters remain recognisable across angles, poses and expressions. Different characters must not collapse into near-identical designs.

### Stage 3 — Layout and scene construction

**Traditional roles:** Layout artist and background artist.

AI responsibilities:
1. Establish scene coordinates and staging.
2. Place characters, props and environment elements.
3. Define foreground, middle-ground and background layers.
4. Set camera framing and movement.
5. Check scale, perspective, eyelines and screen direction.
6. Create or adapt backgrounds to the shot.

**Studio outputs:** Scene layouts, camera paths, background layers and staging references.

**Quality gate:** Characters and objects occupy coherent space; camera framing supports the action and remains continuous across cuts.

### Stage 4 — Key animation and acting

**Traditional roles:** Director and key animator.

AI responsibilities:
1. Translate each action into clear key poses.
2. Define anticipation, action, reaction and follow-through.
3. Plan facial expressions, eye direction and gestures.
4. Define pose timing and holds.
5. Add squash and stretch where appropriate.
6. Ensure weight, balance and readable silhouettes.
7. Review the action as a sequence before filling in frames.

**Studio outputs:** Editable key poses, timing charts, keyframe tracks and acting notes.

**Quality gate:** The action communicates the intended emotion and physical intent even when viewed as key poses alone.

### Stage 5 — Breakdowns and in-betweens

**Traditional roles:** Breakdown and in-between animators.

AI responsibilities:
1. Define how the character moves between key poses.
2. Create breakdown poses that clarify the motion path.
3. Generate or construct intermediate drawings.
4. Control spacing and timing rather than relying on uniform interpolation.
5. Preserve volume, proportions and silhouette.
6. Detect flicker, shape drift and unwanted deformation.
7. Rework weak transitions.

**Studio outputs:** Editable breakdowns, in-between frames, timing and spacing data.

**Quality gate:** Movement is fluid, intentional and anatomically coherent. Smoothness must not come at the cost of character shape or acting.

### Stage 6 — Cleanup, colour and consistency

**Traditional roles:** Cleanup and colour artists.

AI responsibilities:
1. Refine rough drawings into clean production artwork.
2. Maintain line weight and drawing style.
3. Apply approved colours and shading.
4. Preserve character proportions and costume details.
5. Check adjacent frames for flicker and line instability.
6. Flag frames that require redraw or correction.

**Studio outputs:** Clean drawings, colour layers and corrected frame sequences.

**Quality gate:** No distracting line, colour, proportion or identity changes between adjacent frames.

### Stage 7 — Compositing and camera

**Traditional roles:** Compositor and editor.

AI responsibilities:
1. Assemble character, prop and background layers.
2. Apply camera movement and parallax where appropriate.
3. Add lighting, shadows and visual effects.
4. Maintain depth and visual continuity.
5. Check transitions and shot boundaries.
6. Render review versions and final shots.

**Studio outputs:** Composite scenes, camera tracks, effects and final shot renders.

**Quality gate:** The image is cohesive and readable, without layer, camera or compositing errors.

### Stage 8 — Dialogue, lip-sync and sound

**Traditional roles:** Voice director, editor and sound designer.

AI responsibilities:
1. Align dialogue with scene timing.
2. Create phoneme or mouth-shape timing.
3. Match expressions and gestures to speech.
4. Place music and sound effects.
5. Balance dialogue, music and effects.
6. Check sync and scene transitions.

**Studio outputs:** Dialogue tracks, lip-sync tracks, music, effects and final audio mix.

**Quality gate:** Speech and mouth movement are synchronised, dialogue is intelligible, and sound supports rather than overwhelms the scene.

### Stage 9 — Final quality control and delivery

**Traditional roles:** Director, editor and production supervisor.

AI responsibilities:
1. Review the complete scene at normal playback speed.
2. Inspect representative frames and problem areas at frame level.
3. Check character identity, continuity, timing, staging and sound.
4. Record defects with exact scene, shot and frame references.
5. Apply corrections and re-render affected sections.
6. Run final playback and technical export checks.
7. Mark the project approved only after quality gates pass.

**Studio outputs:** Approved project, editable source, final video and production report.

## 5. Live timeline requirements

The timeline is the central shared workspace. It must represent editable production data, not just a video strip.

Recommended tracks:

| Track | Content |
|---|---|
| Storyboard | Storyboard panels and shot references |
| Camera | Framing, movement, zoom and camera keyframes |
| Background | Environment artwork and background animation |
| Props | Independent prop layers and movement |
| Character tracks | Separate artwork, rigs, poses, expressions and motion per character |
| Animation keys | Key poses, breakdowns and timing |
| Cleanup and colour | Final drawing and colour layers |
| Effects | Lighting, shadows, particles and compositing effects |
| Dialogue | Voice and dialogue clips |
| Lip-sync | Mouth shapes and phoneme timing |
| Music and SFX | Music, ambience and sound effects |

Timeline capabilities:
- Frame-accurate playhead and scrubbing
- Play, pause, loop and playback speed
- Zoom and horizontal navigation
- Editable clip boundaries and durations
- Keyframe creation, movement and deletion
- Track visibility and locking
- Layer ordering
- Undo and redo
- Autosave and revision history
- Live preview refresh after AI edits
- Clear states for queued, generating, rendered, failed and approved work

## 6. Studio MCP contract

Studio MCP should expose structured, inspectable production operations. ChatGPT must read state before editing and verify state after editing.

### Project and planning
- Read project and scene state
- Create or update scenes and shots
- Read screenplay, shot list and storyboard
- Update production notes and shot status

### Asset management
- Create, register and retrieve assets
- Submit, validate and version FVIL visual specifications
- Construct and revise artwork through the Visual Reconstruction Engine
- Read character model sheets and design constraints
- Version and approve assets
- Link assets to scenes and timeline tracks

### Timeline editing
- Read timeline and track data
- Create, update and delete clips
- Create and edit keyframes
- Set timing, spacing and interpolation
- Move and trim clips
- Update layer order and visibility
- Read the resulting timeline state

### Rendering and inspection
- Render a shot, frame range or full scene
- Return actual rendered frames
- Return contact sheets and frame metadata
- Report render progress and errors
- Re-render selected frames or shots
- Return output references ChatGPT can inspect

### Quality control
- Record frame-specific defects
- Apply corrections to source artwork or animation data
- Compare revisions
- Track quality-gate status
- Produce a final production report

**Important:** MCP responses must return enough information to verify that an operation happened. A successful tool response is not proof of visual quality.

## 7. AI production loop

1. ChatGPT reads the current project and production state.
2. ChatGPT plans the next task and its acceptance criteria.
3. ChatGPT sends a structured instruction through Studio MCP.
4. The engine performs the work and updates editable project data.
5. The live timeline and preview reflect the change.
6. The engine renders the relevant frames.
7. Studio MCP returns actual frames or a contact sheet plus metadata.
8. ChatGPT inspects the visual result.
9. ChatGPT identifies defects and makes targeted corrections.
10. The engine re-renders the affected section.
11. ChatGPT checks the revision.
12. The shot is approved or returned for another iteration.

The user should be able to watch this loop, pause it, inspect the work and make manual edits at any point.

## 8. Quality standards

Use explicit, repeatable criteria rather than vague claims of professional quality:

- **Character identity:** Stable silhouette, proportions, costume and facial features.
- **Acting:** Readable intention, emotion, eye direction and gestures.
- **Body mechanics:** Weight, balance, contact, anticipation and follow-through.
- **Timing:** Deliberate holds, spacing and rhythm; no accidental uniform motion.
- **Drawing quality:** Stable linework, volume, shapes and colours.
- **Continuity:** Consistent props, backgrounds, screen direction and character positions.
- **Compositing:** Clean layer edges, coherent lighting and no visual artefacts.
- **Audio:** Dialogue sync, intelligibility and balanced mix.
- **Playback:** No missing frames, unintended freezes, flicker or broken transitions.

A shot must not be approved solely because it renders successfully.

## 9. Implementation roadmap

### Phase 1 — Shared production data and live timeline
- Define a stable, versioned project/scene/shot/asset/timeline data model.
- Make timeline state readable and editable through Studio MCP.
- Connect MCP edits to the same state displayed by the Studio editor.
- Implement live preview updates, scrubbing and revision history.
- Verify that user edits and AI edits remain synchronised.

**Exit criteria:** ChatGPT can create and edit timeline elements through MCP, and the user can immediately see and manually adjust those changes in Studio.

### Phase 2 — Character production system
- Define and implement FVIL, a versioned visual instruction language for exact artwork construction.
- Build the in-house Visual Reconstruction Engine: geometry, vector paths, strokes, fills, gradients, shading, textures, layer composition and pixel rendering.
- Convert ChatGPT visual specifications into editable drawing data; support precise coordinates, proportions, constraints, reusable components and drawing order.
- Build character model-sheet and reference management.
- Support layered character artwork.
- Add reusable body and facial rigs.
- Add expressions, mouth shapes, hand poses and pose libraries.
- Add consistency checks and correction workflows.

**Exit criteria:** A character can perform multiple actions and expressions while retaining a recognisable, consistent design.

### Phase 3 — Traditional animation engine
- Implement key poses and breakdowns.
- Implement in-between generation and timing/spacing controls.
- Support anticipation, follow-through, overlapping action and secondary motion.
- Improve drawing cleanup and frame consistency.
- Support selective frame replacement and re-rendering.

**Exit criteria:** A short character performance looks intentional and coherent at normal playback speed, not merely smooth in isolated frames.

### Phase 4 — Layout, backgrounds and compositing
- Add scene layout and camera tracks.
- Support layered backgrounds, props and parallax.
- Add shadows, lighting and effects.
- Improve compositing and shot transitions.

**Exit criteria:** Complete shots can be staged, animated and composited within Studio.

### Phase 5 — AI director and autonomous review
- Give ChatGPT structured access to all production state.
- Implement shot planning and task orchestration.
- Return actual frames and contact sheets through MCP.
- Implement defect reports tied to exact frames and assets.
- Support targeted correction and re-render loops.
- Add explicit shot and sequence approval gates.

**Exit criteria:** ChatGPT can direct, inspect, correct and verify a shot while the user watches the live timeline.

### Phase 6 — Complete short-film validation
Use the existing Akbar–Birbal 30-second project as the production benchmark. Improve it in place rather than discarding it.

- Preserve the existing project and approved assets.
- Rework scenes using the complete production workflow.
- Validate character consistency across every shot.
- Inspect representative and problematic frames.
- Review the full film at normal speed.
- Record defects, corrections and final results.

**Exit criteria:** A complete 30-second film passes visual, animation, continuity, audio and technical checks. Only then scale the workflow to longer episodes.

## 10. Engineering principles and safeguards

- Keep the existing FrameForge Studio project and infrastructure; do not create a parallel replacement system without explicit approval.
- Preserve existing project data and assets during migrations.
- Keep source artwork, FVIL specifications, geometry, paths, rigs, keyframes and timeline data editable.
- Do not require, call or depend on external image-generation models or image-generation APIs.
- Treat binary image streaming only as an optional transport mechanism for moving rendered or imported asset bytes; it is not an artwork-generation method.
- Version assets and production changes.
- Make long-running render jobs observable and recoverable.
- Do not report deployment or completion without production verification.
- Do not approve a shot based only on metadata or successful rendering.
- Use actual rendered frames for visual QA.
- Make corrections traceable to the scene, shot, frame and asset affected.
- Keep the user in control: AI work should be visible, editable, pausable and reversible.

## 11. First implementation priorities

The first practical engineering milestone should be the **shared live timeline and MCP editing loop**, because every later production capability depends on it.

Build and verify this vertical slice:

1. ChatGPT reads a scene and its timeline through MCP.
2. ChatGPT adds a character action with start/end frames and key poses.
3. Studio MCP updates the project data.
4. The editor immediately displays the new clips and keyframes.
5. The engine renders the changed frame range.
6. MCP returns the actual rendered frames.
7. ChatGPT inspects them and makes a correction.
8. The user sees the corrected result on the same timeline.

Once this works reliably, expand the same loop to character design, in-betweening, backgrounds, compositing and audio.

## 12. Definition of success

FrameForge Studio succeeds when a user can provide a story and ChatGPT can coordinate the complete animation production process inside Studio:

- Plan the film and create storyboards.
- Create and maintain consistent characters and assets.
- Stage scenes and direct character performances.
- Build keyframes, breakdowns and in-betweens.
- Assemble backgrounds, props, camera and effects.
- Edit the live timeline through MCP.
- Return actual frames for inspection.
- Correct visual and animation defects iteratively.
- Deliver an editable project and a polished final film.

**The final product is not an AI video generator. It is an AI-operated animation studio with a live, editable production timeline.**
