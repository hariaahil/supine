# Frame-by-frame animation QA skill

This is a mandatory release gate for every animation created or modified in this project.

## Director workflow

1. Save the working project before rendering so the inspected revision is identifiable.
2. Render a preview of the complete timeline at the project's actual output frame rate. Do not substitute one-second samples for frame coverage.
3. Retrieve actual rendered pixels for every frame. Use batches of no more than 24 frames at a time so every batch can be inspected as a contact sheet and individual frames can be retrieved when needed.
4. Inspect every frame in chronological order. Record defects with frame index, timestamp, scene, and shot.
5. Check at minimum:
   - characters and props are fully inside the frame and not unintentionally clipped;
   - characters do not overlap, duplicate, disappear, or change identity unexpectedly;
   - props are correctly attached, scaled, layered, and positioned;
   - backgrounds match the scene location, time, and action;
   - captions, dialogue, and titles do not cover faces or important action;
   - motion is continuous, with no unexpected jumps, flicker, or one-frame glitches;
   - scene and shot transitions are clean;
   - audio and dialogue remain synchronized.
6. For each defect, make a director's decision: adjust the existing shot, replace the faulty frame/asset, or remove and recreate the shot. Do not keep a defective take merely because it rendered successfully.
7. Re-render the corrected timeline and repeat the full-frame inspection. A previous inspection does not approve a later revision.
8. Run structural scene validation and audio synchronization checks, then export only after visual QA passes.

## Fail-closed rules

- A completed render job is not visual approval.
- Scene validation is not visual approval.
- Frame metadata without image pixels is not frame inspection.
- If the MCP cannot return actual rendered frames, improve the MCP retrieval path before claiming QA completion.
- Report exactly how many frames were visually inspected and the frame rate. If any frame was unavailable or uninspected, state that clearly and do not mark the animation approved.

## MCP retrieval contract

The preview_animation MCP tool must support 24-fps frame batches, actual rendered SVG/image data, and a contact sheet for each batch. The director should be able to retrieve individual frame data when a contact sheet reveals a possible defect. Keep batch size bounded to avoid oversized MCP responses.
