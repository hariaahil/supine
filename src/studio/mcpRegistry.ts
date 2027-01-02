import { upsertKeyframe, type TransformEasing } from '../animation';
import { createRigMotionKeyframes, generateNaturalBlinks, sampleBonePose, sampleFacialState, type RigMotionPreset } from './rigAnimation';
import { createBenchmarkStudioDocument } from './benchmarkScene';
import { validateFvilDocument, compileFvilToSvg, svgToDataUrl } from './fvilEngine';
import { initialProject } from '../project';
import { createExtendedMotionKeyframes, generateLipSyncCues, type ExtendedMotionPreset } from './animationEngine';
import { addCostume, applyExpression, createCharacter, createRigPreset } from './characterEngine';
import { validateStudioDocument } from './qaEngine';
import { createScene, createShot, getAutoFramingForShot } from './sceneEngine';
import { generateCharacterArtwork, generateEnvironmentArtwork, generatePropArtwork } from './assetEngine';
import { renderAnimationPreview } from './previewRenderer';
import type {
  CharacterRig,
  ExpressionName,
  RenderJob,
  ShotType,
  StudioDocument,
} from './types';

export interface McpToolDefinition {
  name: string;
  category: 'project' | 'characters' | 'scenes' | 'animation' | 'audio' | 'production';
  description: string;
  requiredParams: string[];
  inputSchema: Record<string, unknown>;
}

export interface McpToolResult {
  ok: boolean;
  tool: string;
  document: StudioDocument;
  data?: unknown;
  error?: string;
}

/**
 * A new project starts as an empty workspace. Content belongs to the project
 * that created it; never seed a new project with the demo monkey story, cast,
 * scenes, dialogue or assets.
 */
export function createInitialStudioDocument(name = 'Untitled Project'): StudioDocument {
  return {
    project: {
      id: 'project-new',
      name,
      duration: initialProject.duration,
      revision: 1,
      tracks: [
        { id: 'track-scenes', name: 'Scenes', kind: 'video', clips: [] },
        { id: 'track-characters', name: 'Characters', kind: 'character', clips: [] },
        { id: 'track-dialogue', name: 'Dialogue', kind: 'voice', clips: [] },
        { id: 'track-music', name: 'Music', kind: 'music', clips: [] },
        { id: 'track-sfx', name: 'Sound effects', kind: 'sfx', clips: [] },
      ],
    },
    screenplay: {
      logline: '',
      genre: '',
      acts: [],
      rawText: '',
    },
    characters: [],
    voiceProfiles: [{ id: 'voice-narrator', name: 'Default Narrator', pitch: 1, rate: 1, lang: 'en-US', tone: 'neutral' }],
    dialogue: [],
    scenes: [],
    assets: [],
    renderSettings: { fps: 24, resolution: '1080p', aspectRatio: '16:9', format: 'webm' },
    renderJobs: [],
    historyMeta: { savedAt: new Date().toISOString(), autosaveEnabled: true, version: 1 },
  };
}
export function normalizeStudioDocument(document: StudioDocument): StudioDocument {
  const profiles = [...(document.voiceProfiles ?? [])];
  const known = new Set(profiles.map(profile => profile.id));
  for (const line of document.dialogue ?? []) {
    if (!line.voiceProfileId || known.has(line.voiceProfileId)) continue;
    profiles.push({ id: line.voiceProfileId, name: line.voiceProfileId === 'voice-narrator' ? 'Default Narrator' : 'Imported Voice', pitch: 1, rate: 1, lang: 'en-US', tone: 'neutral' });
    known.add(line.voiceProfileId);
  }
  const videoClips = document.project.tracks.find(track => track.kind === 'video')?.clips ?? [];
  const dialogueByShot = new Map<string, string[]>();
  for (const line of document.dialogue ?? []) {
    const activeSceneClip = videoClips.filter(clip => line.start >= clip.start && line.start < clip.start + clip.duration).sort((a, b) => b.start - a.start)[0];
    if (!activeSceneClip) continue;
    const scene = document.scenes.find(item => item.id === activeSceneClip.id);
    if (!scene) continue;
    const localTime = line.start - activeSceneClip.start;
    const shot = scene.shots.find(item => localTime >= item.start && localTime < item.start + item.duration);
    if (shot) dialogueByShot.set(shot.id, [...(dialogueByShot.get(shot.id) ?? []), line.id]);
  }
  const scenes = document.scenes.map(scene => ({
    ...scene,
    shots: scene.shots.map(shot => ({
      ...shot,
      characterIds: shot.characterIds?.length ? shot.characterIds : [...scene.characterIds],
      dialogueIds: shot.dialogueIds?.length ? shot.dialogueIds : (dialogueByShot.get(shot.id) ?? []),
    })),
  }));
  return { ...document, voiceProfiles: profiles, scenes };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  // DIRECT REPLICATION PROTOCOL
  { name: 'replicate_animation', category: 'production', description: 'Atomically reconstruct an editable animation from one structured FAIP v1 JSON specification. Send the complete scene, character, prop, shot, camera, keyframe, dialogue and timeline instructions in one MCP call; operations execute in order and the project is saved only if every operation succeeds.', requiredParams: ['spec'], inputSchema: { type: 'object', properties: { spec: { type: 'object', required: ['version','operations'], properties: { version: { type: 'string', enum: ['1.0'] }, name: { type: 'string' }, description: { type: 'string' }, operations: { type: 'array', minItems: 1, maxItems: 256, items: { type: 'object', required: ['tool','arguments'], properties: { tool: { type: 'string' }, arguments: { type: 'object', additionalProperties: true } }, additionalProperties: false } } }, additionalProperties: false } } } },
  // PROJECT
  { name: 'create_project', category: 'project', description: 'Create a new Supine movie project.', requiredParams: ['name'], inputSchema: { type: 'object', properties: { name: { type: 'string' }, duration: { type: 'number' } } } },
  { name: 'update_project', category: 'project', description: 'Update project metadata (name, duration).', requiredParams: [], inputSchema: { type: 'object', properties: { name: { type: 'string' }, duration: { type: 'number' } } } },
  { name: 'get_project', category: 'project', description: 'Return the current project snapshot.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  { name: 'save_project', category: 'project', description: 'Increment revision and mark project saved.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  { name: 'duplicate_project', category: 'project', description: 'Duplicate the current project with a new name.', requiredParams: [], inputSchema: { type: 'object', properties: { name: { type: 'string' } } } },
  // CHARACTERS
  { name: 'create_character', category: 'characters', description: 'Create a reusable character with a default rig.', requiredParams: ['name'], inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' }, personality: { type: 'string' }, preset: { type: 'string' } } } },
  { name: 'update_character', category: 'characters', description: 'Update character attributes.', requiredParams: ['characterId'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' }, personality: { type: 'string' } } } },
  { name: 'create_character_rig', category: 'characters', description: 'Assign or reset a character skeleton rig preset.', requiredParams: ['characterId'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, preset: { type: 'string' } } } },
  { name: 'set_character_expression', category: 'characters', description: 'Set a character facial expression preset.', requiredParams: ['characterId', 'expression'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, expression: { type: 'string' } } } },
  { name: 'set_character_pose', category: 'characters', description: 'Set a character pose label.', requiredParams: ['characterId', 'pose'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, pose: { type: 'string' } } } },
  { name: 'add_character_costume', category: 'characters', description: 'Add and activate a costume variant.', requiredParams: ['characterId', 'name'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, name: { type: 'string' }, primaryColor: { type: 'string' }, secondaryColor: { type: 'string' }, accentColor: { type: 'string' } } } },
  { name: 'import_image_asset', category: 'production', description: 'Import a ChatGPT-generated or external image into the Studio asset library from a base64 data URL, optionally attaching it to a character view or scene background.', requiredParams: ['name','dataUrl','category'], inputSchema: { type: 'object', properties: { name: { type: 'string' }, dataUrl: { type: 'string' }, category: { type: 'string', enum: ['character','background','prop'] }, characterId: { type: 'string' }, view: { type: 'string', enum: ['front','side','back','turnaround'] }, sceneId: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } } } },
  { name: 'generate_character_art', category: 'characters', description: 'Generate native SVG character artwork and attach it to the character front view.', requiredParams: ['characterId'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' } } } },
  // SCENES
  { name: 'create_scene', category: 'scenes', description: 'Create a scene; if its ID already exists as a timeline clip, populate that clip instead of appending a duplicate.', requiredParams: ['title', 'location'], inputSchema: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, location: { type: 'string' }, setting: { type: 'string' }, timeOfDay: { type: 'string' } } } },
  { name: 'update_scene', category: 'scenes', description: 'Update scene title, location, setting, weather, or time of day.', requiredParams: ['sceneId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, title: { type: 'string' }, location: { type: 'string' }, setting: { type: 'string', enum: ['interior','exterior'] }, timeOfDay: { type: 'string' }, weather: { type: 'string' } } } },
  { name: 'get_scene', category: 'scenes', description: 'Retrieve a complete scene specification including shots, props, cast, background and timing.', requiredParams: ['sceneId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' } } } },
  { name: 'remove_character_from_scene', category: 'scenes', description: 'Remove a character reference and its scene-specific character timeline clip.', requiredParams: ['sceneId','characterId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, characterId: { type: 'string' } } } },
  { name: 'remove_prop_from_scene', category: 'scenes', description: 'Remove a specific prop from a scene by exact prop ID.', requiredParams: ['sceneId','propId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, propId: { type: 'string' } } } },
  { name: 'delete_timeline_clip', category: 'animation', description: 'Remove a specific clip from a named timeline track by exact clip ID.', requiredParams: ['trackKind','clipId'], inputSchema: { type: 'object', properties: { trackKind: { type: 'string', enum: ['video','character','voice','music','sfx'] }, clipId: { type: 'string' } } } },
  { name: 'update_timeline_clip', category: 'animation', description: 'Move or resize an exact timeline clip while enforcing project duration bounds.', requiredParams: ['trackKind','clipId'], inputSchema: { type: 'object', properties: { trackKind: { type: 'string', enum: ['video','character','voice','music','sfx'] }, clipId: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, name: { type: 'string' } } } },
  { name: 'update_shot', category: 'scenes', description: 'Update shot metadata, timing, type, and the exact character cast while preserving its camera animation.', requiredParams: ['sceneId','shotId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, shotId: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, shotType: { type: 'string' }, characterIds: { type: 'array', items: { type: 'string' } } } } },
  { name: 'set_frame_sequence', category: 'animation', description: 'Set an ordered sequence of complete rendered frame assets for a scene. Frames are selected by scene-local time during preview rendering.', requiredParams: ['sceneId', 'frames'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, frames: { type: 'array', minItems: 2, maxItems: 240, items: { type: 'object', required: ['time', 'assetId'], properties: { time: { type: 'number', minimum: 0 }, assetId: { type: 'string' } } } } } } },
  { name: 'import_frame_sequence', category: 'production', description: 'Atomically import up to 48 base64 image frames and assign them as an ordered full-frame image sequence to one scene. Validates every frame before changing the project; accepts PNG, JPEG, WebP or SVG data URLs.', requiredParams: ['sceneId', 'frames'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, frames: { type: 'array', minItems: 2, maxItems: 48, items: { type: 'object', required: ['time', 'name', 'dataUrl'], properties: { time: { type: 'number', minimum: 0 }, name: { type: 'string' }, dataUrl: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } } } } } } },
  { name: 'add_background', category: 'scenes', description: 'Attach a background asset ID to a scene.', requiredParams: ['sceneId', 'assetId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, assetId: { type: 'string' } } } },
  { name: 'add_prop', category: 'scenes', description: 'Add a prop instance to a scene.', requiredParams: ['sceneId', 'name'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } } } },
  { name: 'add_character_to_scene', category: 'scenes', description: 'Add a character reference to a scene.', requiredParams: ['sceneId', 'characterId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, characterId: { type: 'string' } } } },
  { name: 'reconstruct_frame', category: 'production', description: 'Reconstruct one editable vector frame from a structured visual blueprint. Supply canvas dimensions and ordered layers containing SVG primitives; the resulting SVG is saved as a native Studio background asset and returned for visual inspection.', requiredParams: ['sceneId','blueprint'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, assetId: { type: 'string' }, blueprint: { type: 'object', properties: { width: { type: 'number' }, height: { type: 'number' }, layers: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, depth: { type: 'number' }, elements: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['rect','circle','ellipse','path','polygon','line','text'] }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, radius: { type: 'number' }, rx: { type: 'number' }, ry: { type: 'number' }, points: { type: 'string' }, d: { type: 'string' }, fill: { type: 'string' }, stroke: { type: 'string' }, strokeWidth: { type: 'number' }, opacity: { type: 'number' }, text: { type: 'string' }, fontSize: { type: 'number' } } } } } } } } } } } },
  { name: 'generate_scene_art', category: 'scenes', description: 'Generate a layered native 2D SVG environment background from the scene location, time and weather, then attach it to the scene.', requiredParams: ['sceneId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' } } } },
  { name: 'generate_prop_art', category: 'scenes', description: 'Generate or refresh native 2D SVG prop artwork, reusing an existing same-name prop when possible.', requiredParams: ['sceneId', 'name'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' } } } },
  { name: 'create_shot', category: 'scenes', description: 'Create a shot inside a scene with auto-framing.', requiredParams: ['sceneId', 'title'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, title: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, shotType: { type: 'string' } } } },
  // ANIMATION
  { name: 'animate_character', category: 'animation', description: 'Apply a motion preset to a character clip.', requiredParams: ['clipId', 'preset'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, preset: { type: 'string' } } } },
  { name: 'apply_motion_preset', category: 'animation', description: 'Alias to apply a reusable motion preset.', requiredParams: ['clipId', 'preset'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, preset: { type: 'string' } } } },
  { name: 'set_keyframe', category: 'animation', description: 'Insert or update a root transform keyframe on a clip, with optional easing, squash-and-stretch (scaleX/scaleY), and arcOffset.', requiredParams: ['clipId', 'time'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, time: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, scaleX: { type: 'number' }, scaleY: { type: 'number' }, arcOffset: { type: 'number' }, rotation: { type: 'number' }, opacity: { type: 'number' }, easing: { type: 'string', enum: ['linear','ease-in','ease-out','ease-in-out','hold','anticipate','overshoot'] } } } },
  { name: 'add_natural_blinks', category: 'animation', description: 'Generate natural periodic blinking facial keyframes across a character clip.', requiredParams: ['clipId'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, intervalSec: { type: 'number' }, startOffset: { type: 'number' } } } },
  { name: 'load_benchmark_scene', category: 'project', description: 'Load the 12-second original benchmark cartoon scene (Pip and the Twilight Lantern) with walk cycle, squash-and-stretch, blinking, 4 facial expressions, camera move, and glow VFX.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  { name: 'build_layered_artwork', category: 'characters', description: 'Build crisp, editable layered vector artwork using FVIL (paths, Bézier curves, ellipses, rects, polygons, lines, linear/radial gradients, blend modes, and reusable palette tokens). Optionally links each named layer as cel-<characterId>-<layerId> for bone-rigged animation, or attaches the composite as a scene background.', requiredParams: ['fvil'], inputSchema: { type: 'object', properties: { fvil: { type: 'object' }, assetId: { type: 'string' }, name: { type: 'string' }, characterId: { type: 'string' }, sceneId: { type: 'string' } } } },
  { name: 'offset_character_clip', category: 'animation', description: 'Apply a constant staging offset across every transform keyframe in a character clip so characters stay separated throughout the shot.', requiredParams: ['clipId'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, xOffset: { type: 'number' }, yOffset: { type: 'number' }, scaleMultiplier: { type: 'number' } } } },
  { name: 'set_bone_keyframe', category: 'animation', description: 'Animate one skeleton bone at a precise time. Bone angles are in degrees; supports arms, forearms, hands, thighs, shins, feet, torso, neck and head.', requiredParams: ['clipId','time','boneId','angle'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, time: { type: 'number' }, boneId: { type: 'string' }, angle: { type: 'number' }, easing: { type: 'string', enum: ['linear','ease-in-out','ease-out'] } } } },
  { name: 'set_facial_keyframe', category: 'animation', description: 'Animate eyes, brows, blink, mouth, jaw and viseme on a character clip.', requiredParams: ['clipId','time'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, time: { type: 'number' }, blink: { type: 'number' }, eyeDirX: { type: 'number' }, eyeDirY: { type: 'number' }, browLeft: { type: 'number' }, browRight: { type: 'number' }, mouthOpen: { type: 'number' }, mouthSmile: { type: 'number' }, jawDrop: { type: 'number' }, headTilt: { type: 'number' }, viseme: { type: 'string' }, easing: { type: 'string', enum: ['linear','ease-in-out','ease-out'] } } } },
  { name: 'sample_character_animation', category: 'animation', description: 'Sample the interpolated bone pose and facial state of a character clip at a local clip time.', requiredParams: ['clipId','time'], inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, time: { type: 'number' } } } },
  { name: 'create_animation_sequence', category: 'animation', description: 'Create a new clip on the character track with a preset.', requiredParams: ['name', 'start', 'duration'], inputSchema: { type: 'object', properties: { name: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, preset: { type: 'string' } } } },
  { name: 'set_camera_movement', category: 'animation', description: 'Add a camera keyframe to a shot.', requiredParams: ['sceneId', 'shotId', 'time'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' }, shotId: { type: 'string' }, time: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number' }, reset: { type: 'boolean' } } } },
  { name: 'preview_animation', category: 'animation', description: 'Retrieve inspectable rendered SVG frames at up to 24 fps. maxFrames supports up to 240 frames (10 seconds at 24 fps); use batches of 24 or fewer when transferring full-resolution frame data. Use start/end and maxFrames for batches; set includeContactSheetData to return a base64 contact sheet or includeFrameData to return each full-resolution frame as base64 for clients that cannot display MCP image content.', requiredParams: [], inputSchema: { type: 'object', properties: { time: { type: 'number' }, start: { type: 'number' }, end: { type: 'number' }, fps: { type: 'number', minimum: 1, maximum: 24 }, maxFrames: { type: 'number', minimum: 1, maximum: 240 }, includeContactSheetData: { type: 'boolean' }, includeFrameData: { type: 'boolean' } } } },
  // AUDIO
  { name: 'add_dialogue', category: 'audio', description: 'Add a dialogue line with automatic lip-sync cues.', requiredParams: ['characterId', 'text'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, text: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, emotion: { type: 'string' } } } },
  { name: 'assign_voice', category: 'audio', description: 'Assign a voice profile to a character.', requiredParams: ['characterId', 'voiceProfileId'], inputSchema: { type: 'object', properties: { characterId: { type: 'string' }, voiceProfileId: { type: 'string' } } } },
  { name: 'generate_lip_sync', category: 'audio', description: 'Regenerate phoneme-to-viseme lip-sync cues for a dialogue line.', requiredParams: ['dialogueId'], inputSchema: { type: 'object', properties: { dialogueId: { type: 'string' } } } },
  { name: 'add_sound_effect', category: 'audio', description: 'Add an SFX clip to the timeline.', requiredParams: ['name', 'start', 'duration'], inputSchema: { type: 'object', properties: { name: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' } } } },
  { name: 'add_music_track', category: 'audio', description: 'Add a music clip to the timeline.', requiredParams: ['name', 'start', 'duration'], inputSchema: { type: 'object', properties: { name: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' } } } },
  { name: 'synchronize_audio', category: 'audio', description: 'Validate and align dialogue cues with timeline bounds.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  // PRODUCTION
  { name: 'create_storyboard', category: 'production', description: 'Generate storyboard shot list from current scenes.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  { name: 'generate_scene_breakdown', category: 'production', description: 'Return a structured breakdown of all scenes and shots.', requiredParams: [], inputSchema: { type: 'object', properties: {} } },
  { name: 'validate_scene', category: 'production', description: 'Run QA validation on the studio document or a single scene.', requiredParams: [], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' } } } },
  { name: 'render_scene', category: 'production', description: 'Queue a render job for a scene.', requiredParams: ['sceneId'], inputSchema: { type: 'object', properties: { sceneId: { type: 'string' } } } },
  { name: 'render_sequence', category: 'production', description: 'Queue a render job for a sequence.', requiredParams: ['sequenceId'], inputSchema: { type: 'object', properties: { sequenceId: { type: 'string' } } } },
  { name: 'export_movie', category: 'production', description: 'Queue a full movie export job.', requiredParams: [], inputSchema: { type: 'object', properties: { format: { type: 'string' } } } },
  { name: 'get_render_status', category: 'production', description: 'Inspect status of a render job or all jobs.', requiredParams: [], inputSchema: { type: 'object', properties: { jobId: { type: 'string' } } } },
];

export function executeMcpTool(
  doc: StudioDocument,
  toolName: string,
  args: Record<string, unknown> = {},
): McpToolResult {
  const def = MCP_TOOLS.find(t => t.name === toolName);
  if (!def) {
    return { ok: false, tool: toolName, document: doc, error: `Unknown MCP tool: "${toolName}"` };
  }
  for (const param of def.requiredParams) {
    if (args[param] === undefined || args[param] === null || args[param] === '') {
      return { ok: false, tool: toolName, document: doc, error: `Missing required parameter: "${param}"` };
    }
  }

  const next: StudioDocument = structuredClone(doc);
  const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

  const ensureTimelineTrack = (kind: 'video' | 'character' | 'voice' | 'music' | 'sfx', name: string) => {
    let track = next.project.tracks.find(item => item.kind === kind);
    if (!track) {
      track = { id: uid('track'), name, kind, clips: [] };
      next.project.tracks.push(track);
    }
    return track;
  };
  const upsertTimelineClip = (kind: 'video' | 'character' | 'voice' | 'music' | 'sfx', name: string, clip: { id: string; name: string; start: number; duration: number; color: string }) => {
    const track = ensureTimelineTrack(kind, name);
    const index = track.clips.findIndex(item => item.id === clip.id);
    if (index >= 0) track.clips[index] = { ...track.clips[index], ...clip };
    else track.clips.push(clip);
    track.clips.sort((a, b) => a.start - b.start);
    return track.clips.find(item => item.id === clip.id)!;
  };
  const findSceneClip = (sceneId: string) => next.project.tracks.find(track => track.kind === 'video')?.clips.find(clip => clip.id === sceneId);

  switch (toolName) {
    case 'replicate_animation': {
      const spec = args.spec;
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
        return { ok: false, tool: toolName, document: doc, error: 'spec must be a FAIP v1 object.' };
      }
      const blueprint = spec as { version?: unknown; operations?: unknown; name?: unknown; description?: unknown };
      if (blueprint.version !== '1.0') {
        return { ok: false, tool: toolName, document: doc, error: 'Unsupported FAIP version. Expected 1.0.' };
      }
      if (!Array.isArray(blueprint.operations) || blueprint.operations.length < 1 || blueprint.operations.length > 256) {
        return { ok: false, tool: toolName, document: doc, error: 'FAIP operations must contain between 1 and 256 instructions.' };
      }
      let working = structuredClone(doc);
      const results: Array<{ index: number; tool: string; data?: unknown }> = [];
      const forbidden = new Set(['replicate_animation', 'create_project', 'duplicate_project']);
      for (let index = 0; index < blueprint.operations.length; index += 1) {
        const operation = blueprint.operations[index] as { tool?: unknown; arguments?: unknown };
        const operationTool = typeof operation?.tool === 'string' ? operation.tool : '';
        if (!operationTool || forbidden.has(operationTool)) {
          return { ok: false, tool: toolName, document: doc, error: `FAIP operation ${index + 1} uses a missing or disallowed tool "${operationTool}".` };
        }
        if (!operation.arguments || typeof operation.arguments !== 'object' || Array.isArray(operation.arguments)) {
          return { ok: false, tool: toolName, document: doc, error: `FAIP operation ${index + 1} arguments must be an object.` };
        }
        const applied = executeMcpTool(working, operationTool, operation.arguments as Record<string, unknown>);
        if (!applied.ok) {
          return { ok: false, tool: toolName, document: doc, error: `FAIP operation ${index + 1} (${operationTool}) failed: ${applied.error ?? 'unknown error'}` };
        }
        working = applied.document;
        results.push({ index: index + 1, tool: operationTool, data: applied.data });
      }
      working.project.revision = Math.max(working.project.revision, doc.project.revision) + 1;
      working.historyMeta.savedAt = new Date().toISOString();
      working.historyMeta.version = (working.historyMeta.version ?? 0) + 1;
      return {
        ok: true,
        tool: toolName,
        document: working,
        data: {
          protocol: 'FAIP',
          version: '1.0',
          name: typeof blueprint.name === 'string' ? blueprint.name : working.project.name,
          description: typeof blueprint.description === 'string' ? blueprint.description : undefined,
          operationCount: results.length,
          results,
          projectId: working.project.id,
          revision: working.project.revision,
        },
      };
    }
    case 'import_image_asset': {
      const name = String(args.name ?? '').trim();
      const dataUrl = String(args.dataUrl ?? '').trim();
      const category = String(args.category ?? '');
      if (!name) return { ok: false, tool: toolName, document: doc, error: 'Image asset name is required.' };
      if (!['character','background','prop'].includes(category)) return { ok: false, tool: toolName, document: doc, error: 'Category must be character, background, or prop.' };
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!match) return { ok: false, tool: toolName, document: doc, error: 'dataUrl must be a base64 PNG, JPEG, WebP, or SVG image.' };
      const base64 = match[2].replace(/\s/g, '');
      if (!base64 || base64.length > 14000000) return { ok: false, tool: toolName, document: doc, error: 'Image is empty or exceeds the 10 MB import limit.' };
      const characterId = typeof args.characterId === 'string' ? args.characterId : undefined;
      const sceneId = typeof args.sceneId === 'string' ? args.sceneId : undefined;
      const view = typeof args.view === 'string' ? args.view : 'front';
      if (characterId && !next.characters.some(item => item.id === characterId)) return { ok: false, tool: toolName, document: doc, error: `Character "${characterId}" not found.` };
      if (sceneId && !next.scenes.some(item => item.id === sceneId)) return { ok: false, tool: toolName, document: doc, error: `Scene "${sceneId}" not found.` };
      if (category === 'character' && !characterId) return { ok: false, tool: toolName, document: doc, error: 'Character assets require characterId.' };
      if (category === 'background' && !sceneId) return { ok: false, tool: toolName, document: doc, error: 'Background assets require sceneId.' };
      if (characterId && !['front','side','back','turnaround'].includes(view)) return { ok: false, tool: toolName, document: doc, error: 'Character view must be front, side, back, or turnaround.' };
      const assetId = uid('asset');
      const asset = { id: assetId, name, category: category as 'character'|'background'|'prop', tags: Array.isArray(args.tags) ? args.tags.map(String).slice(0,30) : [], version: 1, dataUrl, metadata: { status: 'ready' as const, provider: 'openai' as const, mimeType: match[1], createdAt: new Date().toISOString() } };
      next.assets.push(asset);
      if (characterId) {
        const character = next.characters.find(item => item.id === characterId)!;
        character.views = { ...character.views, [view]: assetId };
        character.version += 1;
      }
      if (sceneId) next.scenes.find(item => item.id === sceneId)!.backgroundAssetId = assetId;
      return { ok: true, tool: toolName, document: next, data: { assetId, name, category, characterId, view: characterId ? view : undefined, sceneId, mimeType: match[1], bytesApprox: Math.floor(base64.length * 3 / 4) } };
    }
    case 'generate_character_art': {
      const character = next.characters.find(item => item.id === String(args.characterId));
      if (!character) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      const result = generateCharacterArtwork(character);
      const generatedAssets = [result.asset, ...(result.celLayers ?? [])];
      for (const generated of generatedAssets) {
        const index = next.assets.findIndex(item => item.id === generated.id);
        if (index >= 0) next.assets[index] = generated; else next.assets.push(generated);
      }
      character.views.front = result.characterViews?.front ?? result.dataUrl;
      if (result.characterViews) { character.views.side = result.characterViews.side; character.views.back = result.characterViews.back; character.views.turnaround = result.characterViews.turnaround; }
      character.version += 1;
      return { ok: true, tool: toolName, document: next, data: { assetId: result.asset.id, celLayerIds: (result.celLayers ?? []).map(layer => layer.id), characterId: character.id, format: 'SVG', workflow: 'traditional-2d-cel-layers' } };
    }
    case 'reconstruct_frame': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      if (!args.blueprint || typeof args.blueprint !== 'object' || Array.isArray(args.blueprint)) return { ok: false, tool: toolName, document: doc, error: 'blueprint must be an object.' };
      const blueprint = args.blueprint as { width?: number; height?: number; layers?: Array<{ name?: string; depth?: number; elements?: Array<Record<string, unknown>> }> };
      const width = Number(blueprint.width ?? 1920), height = Number(blueprint.height ?? 1080);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 64 || height < 64 || width > 4096 || height > 4096) return { ok: false, tool: toolName, document: doc, error: 'Blueprint dimensions must be between 64 and 4096 pixels.' };
      if (!Array.isArray(blueprint.layers) || blueprint.layers.length < 1 || blueprint.layers.length > 100) return { ok: false, tool: toolName, document: doc, error: 'Blueprint must contain 1 to 100 ordered layers.' };
      const escSvg = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;' }[ch]!));
      const num = (value: unknown, fallback = 0) => { const n = Number(value ?? fallback); return Number.isFinite(n) ? Math.max(-100000, Math.min(100000, n)) : fallback; };
      const color = (value: unknown, fallback = 'none') => { const s = String(value ?? fallback); return /^(#[0-9a-f]{3,8}|rgba?\([0-9.,%\s]+\)|[a-zA-Z]+|none|url\(#[a-zA-Z0-9_-]+\))$/i.test(s) ? s : fallback; };
      let elements: string;
      try {
        elements = blueprint.layers.map((layer, li) => {
        if (!Array.isArray(layer.elements) || layer.elements.length > 2000) throw new Error(`Layer ${li} must contain at most 2000 elements.`);
        const body = (layer.elements ?? []).map((el, ei) => {
          const type = String(el.type ?? '');
          const x=num(el.x), y=num(el.y), fill=color(el.fill), stroke=color(el.stroke), sw=Math.max(0,num(el.strokeWidth,1)), opacity=Math.max(0,Math.min(1,num(el.opacity,1)));
          const common = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" opacity="${opacity}"`;
          if (type === 'rect') return `<rect x="${x}" y="${y}" width="${Math.max(0,num(el.width))}" height="${Math.max(0,num(el.height))}" rx="${Math.max(0,num(el.radius))}" ${common}/>`;
          if (type === 'circle') return `<circle cx="${x}" cy="${y}" r="${Math.max(0,num(el.radius))}" ${common}/>`;
          if (type === 'ellipse') return `<ellipse cx="${x}" cy="${y}" rx="${Math.max(0,num(el.rx))}" ry="${Math.max(0,num(el.ry))}" ${common}/>`;
          if (type === 'line') return `<line x1="${x}" y1="${y}" x2="${num(el.width)}" y2="${num(el.height)}" stroke="${stroke === 'none' ? '#000' : stroke}" stroke-width="${sw}" opacity="${opacity}"/>`;
          if (type === 'polygon') { const points=String(el.points ?? ''); if (!/^[0-9eE+.,\s-]+$/.test(points)) throw new Error(`Invalid polygon points at layer ${li}, element ${ei}.`); return `<polygon points="${points}" ${common}/>`; }
          if (type === 'path') { const d=String(el.d ?? ''); if (!/^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\s-]+$/.test(d)) throw new Error(`Invalid path data at layer ${li}, element ${ei}.`); return `<path d="${d}" ${common}/>`; }
          if (type === 'text') return `<text x="${x}" y="${y}" fill="${fill === 'none' ? '#111' : fill}" font-size="${Math.max(1,num(el.fontSize,24))}" stroke="${stroke}" opacity="${opacity}">${escSvg(el.text)}</text>`;
          throw new Error(`Unsupported primitive "${type}" at layer ${li}, element ${ei}.`);
        }).join('');
        return `<g data-layer="${escSvg(layer.name ?? `Layer ${li+1}`)}" data-depth="${num(layer.depth,li)}">${body}</g>`;
      }).join('');
      } catch (error) {
        return { ok: false, tool: toolName, document: doc, error: error instanceof Error ? error.message : 'Invalid SVG blueprint.' };
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements}</svg>`;
      const assetId = typeof args.assetId === 'string' && args.assetId.trim() ? args.assetId.trim() : uid('asset');
      if (next.assets.some(item => item.id === assetId)) return { ok: false, tool: toolName, document: doc, error: `Asset id "${assetId}" already exists.` };
      const asset = { id: assetId, name: `${scene.title} — reconstructed frame`, category: 'background' as const, tags: ['visual-reconstruction','editable-svg'], version: 1, dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, metadata: { status: 'ready' as const, provider: 'manual' as const, mimeType: 'image/svg+xml', width, height, createdAt: new Date().toISOString() } };
      next.assets.push(asset);
      scene.backgroundAssetId = assetId;
      scene.status = 'in-progress';
      return { ok: true, tool: toolName, document: next, data: { assetId, sceneId: scene.id, width, height, layerCount: blueprint.layers.length, elementCount: blueprint.layers.reduce((sum, layer) => sum + (layer.elements?.length ?? 0), 0), mimeType: 'image/svg+xml', dataUrl: asset.dataUrl } };
    }
    case 'generate_scene_art': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const result = generateEnvironmentArtwork(scene);
      const index = next.assets.findIndex(item => item.id === result.asset.id);
      if (index >= 0) next.assets[index] = result.asset; else next.assets.push(result.asset);
      scene.backgroundAssetId = result.asset.id;
      return { ok: true, tool: toolName, document: next, data: { assetId: result.asset.id, sceneId: scene.id, format: 'SVG' } };
    }
    case 'generate_prop_art': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const result = generatePropArtwork(String(args.name), scene.id);
      const index = next.assets.findIndex(item => item.id === result.asset.id);
      if (index >= 0) next.assets[index] = result.asset; else next.assets.push(result.asset);
      const existing = scene.props.find(item => item.name.trim().toLowerCase() === String(args.name).trim().toLowerCase());
      const prop = existing ?? { id: uid('prop'), name: String(args.name), x: Number(args.x ?? 0), y: Number(args.y ?? 0), scale: 1, rotation: 0 };
      prop.assetId = result.asset.id;
      if (typeof args.x === 'number') prop.x = args.x;
      if (typeof args.y === 'number') prop.y = args.y;
      if (typeof args.scale === 'number' && Number.isFinite(args.scale)) prop.scale = Math.max(0.1, Math.min(4, args.scale));
      if (!existing) scene.props.push(prop);
      return { ok: true, tool: toolName, document: next, data: { assetId: result.asset.id, propId: prop.id, format: 'SVG', reusedExistingProp: !!existing } };
    }
    case 'create_project': {
      const fresh = createInitialStudioDocument(String(args.name));
      if (typeof args.duration === 'number' && args.duration > 0) fresh.project.duration = args.duration;
      return { ok: true, tool: toolName, document: fresh, data: fresh.project };
    }
    case 'update_project': {
      if (typeof args.name === 'string') next.project.name = args.name;
      if (typeof args.duration === 'number' && args.duration > 0) next.project.duration = args.duration;
      next.project.revision += 1;
      return { ok: true, tool: toolName, document: next, data: next.project };
    }
    case 'get_project':
      return { ok: true, tool: toolName, document: doc, data: doc.project };
    case 'save_project':
      next.project.revision += 1;
      next.historyMeta.savedAt = new Date().toISOString();
      next.historyMeta.version += 1;
      return { ok: true, tool: toolName, document: next, data: next.historyMeta };
    case 'duplicate_project':
      next.project.id = uid('project');
      next.project.name = typeof args.name === 'string' ? args.name : `${doc.project.name} (Copy)`;
      next.project.revision = 1;
      return { ok: true, tool: toolName, document: next, data: next.project };

    case 'create_character': {
      const character = createCharacter({
        id: typeof args.id === 'string' ? args.id : uid('char'),
        name: String(args.name),
        role: typeof args.role === 'string' ? args.role : undefined,
        personality: typeof args.personality === 'string' ? args.personality : undefined,
        preset: (args.preset as CharacterRig['preset']) ?? 'humanoid',
      });
      // MCP-created characters must be render-ready: generate native artwork and
      // transparent cel layers at creation time so animation presets can articulate
      // the character without requiring a separate UI-only generation step.
      const artwork = generateCharacterArtwork(character);
      character.views.front = artwork.characterViews?.front ?? artwork.dataUrl;
      if (artwork.characterViews) {
        character.views.side = artwork.characterViews.side;
        character.views.back = artwork.characterViews.back;
        character.views.turnaround = artwork.characterViews.turnaround;
      }
      next.assets.push(artwork.asset, ...(artwork.celLayers ?? []));
      character.version += 1;
      next.characters.push(character);
      return { ok: true, tool: toolName, document: next, data: character };
    }
    case 'update_character': {
      const ch = next.characters.find(c => c.id === String(args.characterId));
      if (!ch) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      if (typeof args.name === 'string') ch.name = args.name;
      if (typeof args.role === 'string') ch.role = args.role;
      if (typeof args.personality === 'string') ch.personality = args.personality;
      ch.version += 1;
      return { ok: true, tool: toolName, document: next, data: ch };
    }
    case 'create_character_rig': {
      const ch = next.characters.find(c => c.id === String(args.characterId));
      if (!ch) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      ch.rig = createRigPreset((args.preset as CharacterRig['preset']) ?? 'humanoid');
      return { ok: true, tool: toolName, document: next, data: ch.rig };
    }
    case 'set_character_expression': {
      const idx = next.characters.findIndex(c => c.id === String(args.characterId));
      if (idx < 0) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      next.characters[idx] = applyExpression(next.characters[idx], args.expression as ExpressionName);
      return { ok: true, tool: toolName, document: next, data: next.characters[idx] };
    }
    case 'set_character_pose': {
      const ch = next.characters.find(c => c.id === String(args.characterId));
      if (!ch) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      ch.pose = String(args.pose);
      return { ok: true, tool: toolName, document: next, data: ch };
    }
    case 'add_character_costume': {
      const idx = next.characters.findIndex(c => c.id === String(args.characterId));
      if (idx < 0) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      next.characters[idx] = addCostume(next.characters[idx], {
        id: uid('costume'),
        name: String(args.name),
        primaryColor: typeof args.primaryColor === 'string' ? args.primaryColor : '#3498db',
        secondaryColor: typeof args.secondaryColor === 'string' ? args.secondaryColor : '#2c3e50',
        accentColor: typeof args.accentColor === 'string' ? args.accentColor : '#f1c40f',
      });
      return { ok: true, tool: toolName, document: next, data: next.characters[idx] };
    }

    case 'create_scene': {
      const scene = createScene({
        id: typeof args.id === 'string' ? args.id : uid('scene'),
        title: String(args.title),
        location: String(args.location),
        setting: (args.setting as 'exterior' | 'interior') ?? 'exterior',
        timeOfDay: (args.timeOfDay as 'day' | 'sunset' | 'night' | 'dawn') ?? 'day',
      });
      if (next.scenes.some(item => item.id === scene.id)) return { ok: false, tool: toolName, document: doc, error: `Scene "${scene.id}" already exists.` };
      const sceneTrack = ensureTimelineTrack('video', 'Scenes');
      const existingClip = sceneTrack.clips.find(clip => clip.id === scene.id);
      next.scenes.push(scene);
      if (existingClip) {
        existingClip.name = scene.title;
        return { ok: true, tool: toolName, document: next, data: { ...scene, timelineStart: existingClip.start, timelineDuration: existingClip.duration, reusedTimelineClip: true } };
      }
      const start = sceneTrack.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);
      const duration = Math.min(8, next.project.duration - start);
      if (duration <= 0) return { ok: false, tool: toolName, document: doc, error: 'Project duration has no remaining space for another scene.' };
      upsertTimelineClip('video', 'Scenes', { id: scene.id, name: scene.title, start, duration, color: '#3978aa' });
      return { ok: true, tool: toolName, document: next, data: scene };
    }
    case 'update_scene': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      if (typeof args.title === 'string') scene.title = args.title;
      if (typeof args.location === 'string') scene.location = args.location;
      if (args.setting === 'interior' || args.setting === 'exterior') scene.setting = args.setting;
      if (typeof args.timeOfDay === 'string') scene.timeOfDay = args.timeOfDay as typeof scene.timeOfDay;
      if (typeof args.weather === 'string') scene.weather = args.weather as typeof scene.weather;
      const sceneClip = findSceneClip(scene.id);
      if (sceneClip) sceneClip.name = scene.title;
      return { ok: true, tool: toolName, document: next, data: scene };
    }
    case 'get_scene': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const timelineClip = findSceneClip(scene.id);
      return { ok: true, tool: toolName, document: doc, data: { ...scene, timelineStart: timelineClip?.start, timelineDuration: timelineClip?.duration } };
    }
    case 'remove_character_from_scene': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const characterId = String(args.characterId);
      scene.characterIds = scene.characterIds.filter(id => id !== characterId);
      const characterTrack = next.project.tracks.find(track => track.kind === 'character');
      if (characterTrack) characterTrack.clips = characterTrack.clips.filter(clip => clip.id !== `scene-character-${scene.id}-${characterId}`);
      return { ok: true, tool: toolName, document: next, data: { sceneId: scene.id, characterId, remainingCharacterIds: scene.characterIds } };
    }
    case 'remove_prop_from_scene': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const index = scene.props.findIndex(prop => prop.id === String(args.propId));
      if (index < 0) return { ok: false, tool: toolName, document: doc, error: `Prop "${args.propId}" not found in scene "${args.sceneId}".` };
      const [removed] = scene.props.splice(index, 1);
      return { ok: true, tool: toolName, document: next, data: removed };
    }
    case 'delete_timeline_clip': {
      const trackKind = String(args.trackKind);
      const track = next.project.tracks.find(item => item.kind === trackKind);
      if (!track) return { ok: false, tool: toolName, document: doc, error: `Track "${trackKind}" not found.` };
      const index = track.clips.findIndex(clip => clip.id === String(args.clipId));
      if (index < 0) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found on track "${trackKind}".` };
      const [removed] = track.clips.splice(index, 1);
      return { ok: true, tool: toolName, document: next, data: removed };
    }
    case 'update_timeline_clip': {
      const trackKind = String(args.trackKind);
      const track = next.project.tracks.find(item => item.kind === trackKind);
      if (!track) return { ok: false, tool: toolName, document: doc, error: `Track "${trackKind}" not found.` };
      const clip = track.clips.find(item => item.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found on track "${trackKind}".` };
      const start = typeof args.start === 'number' ? args.start : clip.start;
      const duration = typeof args.duration === 'number' ? args.duration : clip.duration;
      if (!Number.isFinite(start) || !Number.isFinite(duration) || start < 0 || duration <= 0 || start + duration > next.project.duration + 0.0001) {
        return { ok: false, tool: toolName, document: doc, error: 'Timeline clip must remain within project bounds with a positive duration.' };
      }
      clip.start = start;
      clip.duration = duration;
      if (typeof args.name === 'string') clip.name = args.name;
      return { ok: true, tool: toolName, document: next, data: clip };
    }
    case 'update_shot': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const shot = scene.shots.find(item => item.id === String(args.shotId));
      if (!shot) return { ok: false, tool: toolName, document: doc, error: `Shot "${args.shotId}" not found in scene "${args.sceneId}".` };
      if (typeof args.title === 'string') shot.title = args.title;
      if (typeof args.description === 'string') shot.description = args.description;
      if (typeof args.start === 'number') shot.start = Math.max(0, args.start);
      if (typeof args.duration === 'number') shot.duration = Math.max(0.5, args.duration);
      if (Array.isArray(args.characterIds)) {
        const knownIds = new Set(next.characters.map(character => character.id));
        shot.characterIds = [...new Set(args.characterIds.map(String))].filter(id => knownIds.has(id) && scene.characterIds.includes(id));
      }
      if (typeof args.shotType === 'string') {
        shot.shotType = args.shotType as ShotType;
        shot.cameraDirection = shot.shotType;
        if (shot.cameraKeyframes.length) Object.assign(shot.cameraKeyframes[0], getAutoFramingForShot(shot.shotType));
      }
      const sceneClip = findSceneClip(scene.id);
      if (sceneClip) sceneClip.duration = Math.min(next.project.duration - sceneClip.start, Math.max(sceneClip.duration, ...scene.shots.map(item => item.start + item.duration)));
      return { ok: true, tool: toolName, document: next, data: shot };
    }
    case 'set_frame_sequence': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      if (!Array.isArray(args.frames) || args.frames.length < 2 || args.frames.length > 240) return { ok: false, tool: toolName, document: doc, error: 'frames must contain 2 to 240 complete-frame assets.' };
      const frames = args.frames.map((item, index) => {
        if (!item || typeof item !== 'object') throw new Error(`Frame ${index} must be an object.`);
        const time = Number((item as Record<string, unknown>).time);
        const assetId = String((item as Record<string, unknown>).assetId ?? '');
        if (!Number.isFinite(time) || time < 0 || !assetId) throw new Error(`Frame ${index} needs a non-negative time and assetId.`);
        if (!next.assets.some(asset => asset.id === assetId)) throw new Error(`Frame asset "${assetId}" was not found.`);
        return { time, assetId };
      }).sort((a,b) => a.time-b.time);
      if (frames.some((frame,index) => index > 0 && frame.time <= frames[index-1].time)) return { ok: false, tool: toolName, document: doc, error: 'Frame times must be unique and strictly increasing.' };
      scene.frameSequence = frames;
      return { ok: true, tool: toolName, document: next, data: { sceneId: scene.id, frameCount: frames.length, start: frames[0].time, end: frames[frames.length-1].time } };
    }
    case 'import_frame_sequence': {
      const scene = next.scenes.find(item => item.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const mode = (args.mode === 'merge' || args.mode === 'append' || args.mode === 'replace') ? args.mode : 'replace';
      const minFrames = mode === 'replace' ? 2 : 1;
      if (!Array.isArray(args.frames) || args.frames.length < minFrames || args.frames.length > 48) {
        return { ok: false, tool: toolName, document: doc, error: `frames must contain ${minFrames} to 48 image frames.` };
      }
      const expectedWidth = args.expectedWidth !== undefined ? Number(args.expectedWidth) : undefined;
      const expectedHeight = args.expectedHeight !== undefined ? Number(args.expectedHeight) : undefined;
      const prepared: Array<{ time: number; name: string; dataUrl: string; mimeType: string; tags: string[] }> = [];
      let totalBase64Length = 0;
      for (let index = 0; index < args.frames.length; index += 1) {
        const item = args.frames[index];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return { ok: false, tool: toolName, document: doc, error: `Frame ${index} must be an object.` };
        }
        const frame = item as Record<string, unknown>;
        const time = Number(frame.time);
        const name = String(frame.name ?? `Frame ${index + 1}`).trim();
        const dataUrl = String(frame.dataUrl ?? '').trim();
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i);
        if (!Number.isFinite(time) || time < 0 || !name || !match) {
          return { ok: false, tool: toolName, document: doc, error: `Frame ${index} needs a non-negative time, name and base64 PNG/JPEG/WebP/SVG data URL.` };
        }
        const base64 = match[2].replace(/\s/g, '');
        if (!base64 || base64.length > 14000000) {
          return { ok: false, tool: toolName, document: doc, error: `Frame ${index} is empty or exceeds the 10 MB image limit.` };
        }
        // Validate PNG binary dimensions when requested
        if (match[1].toLowerCase() === 'image/png' && (expectedWidth !== undefined || expectedHeight !== undefined)) {
          const headerBytes = Uint8Array.from(atob(base64.slice(0, 64)), c => c.charCodeAt(0));
          if (headerBytes.length >= 24 && headerBytes[0] === 137 && headerBytes[1] === 80 && headerBytes[2] === 78 && headerBytes[3] === 71) {
            const readU32 = (o: number) => ((headerBytes[o] << 24) | (headerBytes[o + 1] << 16) | (headerBytes[o + 2] << 8) | headerBytes[o + 3]) >>> 0;
            const w = readU32(16);
            const h = readU32(20);
            if ((expectedWidth !== undefined && w !== expectedWidth) || (expectedHeight !== undefined && h !== expectedHeight)) {
              return { ok: false, tool: toolName, document: doc, error: `Frame ${index} dimensions ${w}x${h} do not match expected ${expectedWidth ?? '?'}x${expectedHeight ?? '?'}.` };
            }
          }
        }
        totalBase64Length += base64.length;
        if (totalBase64Length > 22000000) {
          return { ok: false, tool: toolName, document: doc, error: 'Combined image data exceeds the 16 MB batch limit.' };
        }
        prepared.push({
          time, name, dataUrl, mimeType: match[1],
          tags: Array.isArray(frame.tags) ? frame.tags.map(String).slice(0, 30) : ['frame-sequence'],
        });
      }
      prepared.sort((a, b) => a.time - b.time);
      if (prepared.some((frame, index) => index > 0 && frame.time <= prepared[index - 1].time)) {
        return { ok: false, tool: toolName, document: doc, error: 'Frame times must be unique and strictly increasing.' };
      }
      if (prepared.some(frame => frame.time > (findSceneClip(scene.id)?.duration ?? next.project.duration))) {
        return { ok: false, tool: toolName, document: doc, error: 'A frame time exceeds the scene clip duration.' };
      }
      const imported = prepared.map(frame => {
        const assetId = uid('asset');
        next.assets.push({
          id: assetId, name: frame.name, category: 'background' as const,
          tags: frame.tags, version: 1, dataUrl: frame.dataUrl,
          metadata: { status: 'ready' as const, provider: 'manual' as const, mimeType: frame.mimeType, createdAt: new Date().toISOString() },
        });
        return { time: frame.time, assetId };
      });
      let replacedCount = 0;
      if (mode === 'replace') {
        scene.frameSequence = imported;
      } else {
        const existing = [...(scene.frameSequence ?? [])];
        for (const entry of imported) {
          const dupIdx = existing.findIndex(item => Math.abs(item.time - entry.time) < 1e-4);
          if (dupIdx >= 0) {
            existing[dupIdx] = entry;
            replacedCount += 1;
          } else {
            existing.push(entry);
          }
        }
        existing.sort((a, b) => a.time - b.time);
        scene.frameSequence = existing;
      }
      scene.status = 'in-progress';
      return {
        ok: true, tool: toolName, document: next,
        data: {
          sceneId: scene.id,
          mode,
          frameCount: imported.length,
          totalSceneFrames: scene.frameSequence.length,
          replacedCount,
          firstTime: imported[0].time,
          lastTime: imported[imported.length - 1].time,
          assetIds: imported.map(frame => frame.assetId),
          totalBytesApprox: Math.floor(totalBase64Length * 3 / 4),
        },
      };
    }
    case 'add_background': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      scene.backgroundAssetId = String(args.assetId);
      return { ok: true, tool: toolName, document: next, data: scene };
    }
    case 'add_prop': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const prop = { id: uid('prop'), name: String(args.name), x: Number(args.x ?? 0), y: Number(args.y ?? 0), scale: 1, rotation: 0 };
      scene.props.push(prop);
      return { ok: true, tool: toolName, document: next, data: prop };
    }
    case 'add_character_to_scene': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const cid = String(args.characterId);
      const character = next.characters.find(item => item.id === cid);
      if (!character) return { ok: false, tool: toolName, document: doc, error: `Character "${cid}" not found.` };
      if (!scene.characterIds.includes(cid)) scene.characterIds.push(cid);
      const sceneClip = findSceneClip(scene.id);
      upsertTimelineClip('character', 'Characters', {
        id: `scene-character-${scene.id}-${cid}`,
        name: character.name,
        start: sceneClip?.start ?? 0,
        duration: sceneClip?.duration ?? Math.min(8, next.project.duration),
        color: '#8058b8',
      });
      return { ok: true, tool: toolName, document: next, data: scene };
    }
    case 'create_shot': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      if (!scene) return { ok: false, tool: toolName, document: doc, error: `Scene "${args.sceneId}" not found.` };
      const shot = createShot({
        id: uid('shot'),
        sceneId: scene.id,
        title: String(args.title),
        start: Number(args.start ?? 0),
        duration: Number(args.duration ?? 4),
        shotType: (args.shotType as ShotType) ?? 'medium',
      });
      scene.shots.push(shot);
      const sceneClip = findSceneClip(scene.id);
      if (sceneClip) sceneClip.duration = Math.min(next.project.duration - sceneClip.start, Math.max(sceneClip.duration, shot.start + shot.duration));
      return { ok: true, tool: toolName, document: next, data: shot };
    }

    case 'animate_character':
    case 'apply_motion_preset': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      clip.keyframes = createExtendedMotionKeyframes(clip.duration, args.preset as ExtendedMotionPreset);
      const rigPreset = String(args.preset) as RigMotionPreset;
      if (['idle','walk','run','jump','talk','listen','laugh','cry','dance','wave','point','surprised'].includes(rigPreset)) {
        const rig = createRigMotionKeyframes(clip.duration, rigPreset);
        clip.boneKeyframes = rig.bones;
        clip.facialKeyframes = rig.facial;
      }
      return { ok: true, tool: toolName, document: next, data: { transform: clip.keyframes, bones: clip.boneKeyframes ?? [], facial: clip.facialKeyframes ?? [] } };
    }
    case 'set_bone_keyframe': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      const boneId = String(args.boneId) as import('./types').BoneId;
      const allowed = ['root','hips','torso','neck','head','armL','forearmL','handL','armR','forearmR','handR','legL','shinL','footL','legR','shinR','footR'];
      if (!allowed.includes(boneId)) return { ok: false, tool: toolName, document: doc, error: `Unknown bone id: "${boneId}".` };
      const frames = clip.boneKeyframes ?? [];
      const index = frames.findIndex(f => Math.abs(f.time - Number(args.time)) < 0.0001);
      const current = index >= 0 ? frames[index] : { id: uid('bone'), time: Number(args.time), angles: {}, easing: 'ease-in-out' as const };
      current.angles = { ...current.angles, [boneId]: Number(args.angle) };
      if (typeof args.easing === 'string') current.easing = args.easing as 'linear'|'ease-in-out'|'ease-out';
      if (index >= 0) frames[index] = current; else frames.push(current);
      clip.boneKeyframes = frames.sort((a,b)=>a.time-b.time);
      return { ok: true, tool: toolName, document: next, data: clip.boneKeyframes };
    }
    case 'set_facial_keyframe': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      const state: Record<string, unknown> = {};
      for (const key of ['blink','eyeDirX','eyeDirY','browLeft','browRight','mouthOpen','mouthSmile','jawDrop','headTilt','viseme']) if (args[key] !== undefined) state[key] = args[key];
      const frames = clip.facialKeyframes ?? [];
      const index = frames.findIndex(f => Math.abs(f.time - Number(args.time)) < 0.0001);
      const current = index >= 0 ? frames[index] : { id: uid('face'), time: Number(args.time), state: {}, easing: 'ease-in-out' as const };
      current.state = { ...current.state, ...state } as typeof current.state;
      if (typeof args.easing === 'string') current.easing = args.easing as 'linear'|'ease-in-out'|'ease-out';
      if (index >= 0) frames[index] = current; else frames.push(current);
      clip.facialKeyframes = frames.sort((a,b)=>a.time-b.time);
      return { ok: true, tool: toolName, document: next, data: clip.facialKeyframes };
    }
    case 'sample_character_animation': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      const base = { blink:0, eyeDirX:0, eyeDirY:0, browLeft:0, browRight:0, mouthOpen:.05, mouthSmile:.1, viseme:'rest' as const, jawDrop:0, headTilt:0 };
      return { ok: true, tool: toolName, document: doc, data: { bones: sampleBonePose(clip.boneKeyframes ?? [], Number(args.time)), facial: sampleFacialState(clip.facialKeyframes ?? [], Number(args.time), base) } };
    }
    case 'set_keyframe': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      clip.keyframes = upsertKeyframe(clip.keyframes, {
        id: uid('kf'),
        time: Number(args.time),
        x: Number(args.x ?? 0),
        y: Number(args.y ?? 0),
        scale: Number(args.scale ?? 1),
        rotation: Number(args.rotation ?? 0),
        opacity: Number(args.opacity ?? 1),
        ...(args.scaleX !== undefined ? { scaleX: Number(args.scaleX) } : {}),
        ...(args.scaleY !== undefined ? { scaleY: Number(args.scaleY) } : {}),
        ...(args.arcOffset !== undefined ? { arcOffset: Number(args.arcOffset) } : {}),
        ...(typeof args.easing === 'string' ? { easing: args.easing as TransformEasing } : {}),
      });
      return { ok: true, tool: toolName, document: next, data: clip.keyframes };
    }
    case 'add_natural_blinks': {
      const clip = next.project.tracks.flatMap(t => t.clips).find(c => c.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Clip "${args.clipId}" not found.` };
      const intervalSec = args.intervalSec !== undefined ? Number(args.intervalSec) : 3.2;
      const startOffset = args.startOffset !== undefined ? Number(args.startOffset) : 0.9;
      const blinks = generateNaturalBlinks(clip.duration, intervalSec, startOffset);
      clip.facialKeyframes = [...(clip.facialKeyframes ?? []), ...blinks].sort((a, b) => a.time - b.time);
      return { ok: true, tool: toolName, document: next, data: { clipId: clip.id, blinksAdded: blinks.length / 3, facialKeyframes: clip.facialKeyframes.length } };
    }
    case 'load_benchmark_scene': {
      const bench = createBenchmarkStudioDocument();
      return { ok: true, tool: toolName, document: bench, data: { projectId: bench.project.id, name: bench.project.name, duration: bench.project.duration, characterIds: bench.characters.map(c => c.id), sceneIds: bench.scenes.map(s => s.id) } };
    }
    case 'build_layered_artwork': {
      const validation = validateFvilDocument(args.fvil);
      if (!validation.ok || !validation.document) {
        return { ok: false, tool: toolName, document: doc, error: `Invalid FVIL document: ${validation.errors.join(' ')}` };
      }
      const fvil = validation.document;
      const baseId = typeof args.assetId === 'string' && args.assetId.trim() ? args.assetId.trim() : uid('fvil');
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Layered FVIL Artwork';
      const compositeUrl = svgToDataUrl(compileFvilToSvg(fvil));
      const now = new Date().toISOString();
      const upsertAsset = (id: string, assetName: string, category: 'character' | 'background' | 'prop', dataUrl: string) => {
        const idx = next.assets.findIndex(a => a.id === id);
        const item = {
          id,
          name: assetName,
          category,
          tags: ['fvil', 'layered'],
          version: idx >= 0 ? next.assets[idx].version + 1 : 1,
          dataUrl,
          metadata: { status: 'ready' as const, provider: 'custom' as const, model: 'fvil-1.0', mimeType: 'image/svg+xml', width: fvil.width, height: fvil.height, updatedAt: now },
        };
        if (idx >= 0) next.assets[idx] = item;
        else next.assets.push(item);
      };
      const characterId = typeof args.characterId === 'string' ? args.characterId : undefined;
      const sceneId = typeof args.sceneId === 'string' ? args.sceneId : undefined;
      const createdLayerIds: string[] = [];
      if (characterId) {
        const ch = next.characters.find(c => c.id === characterId);
        if (!ch) return { ok: false, tool: toolName, document: doc, error: `Character "${characterId}" not found.` };
        for (const layer of fvil.layers) {
          const celId = `cel-${characterId}-${layer.id}`;
          upsertAsset(celId, `${ch.name} - ${layer.name ?? layer.id}`, 'character', svgToDataUrl(compileFvilToSvg(fvil, [layer.id])));
          createdLayerIds.push(celId);
        }
        ch.views.front = compositeUrl;
        upsertAsset(baseId, name, 'character', compositeUrl);
      } else if (sceneId) {
        const sc = next.scenes.find(s => s.id === sceneId);
        if (!sc) return { ok: false, tool: toolName, document: doc, error: `Scene "${sceneId}" not found.` };
        upsertAsset(baseId, name, 'background', compositeUrl);
        sc.backgroundAssetId = baseId;
      } else {
        upsertAsset(baseId, name, 'prop', compositeUrl);
      }
      return { ok: true, tool: toolName, document: next, data: { assetId: baseId, width: fvil.width, height: fvil.height, layerCount: fvil.layers.length, createdLayerIds } };
    }
    case 'offset_character_clip': {
      const characterTrack = next.project.tracks.find(track => track.kind === 'character');
      const clip = characterTrack?.clips.find(item => item.id === String(args.clipId));
      if (!clip) return { ok: false, tool: toolName, document: doc, error: `Character clip "${args.clipId}" not found.` };
      const xOffset = Number(args.xOffset ?? 0);
      const yOffset = Number(args.yOffset ?? 0);
      const scaleMultiplier = Number(args.scaleMultiplier ?? 1);
      if (![xOffset, yOffset, scaleMultiplier].every(Number.isFinite) || scaleMultiplier <= 0) {
        return { ok: false, tool: toolName, document: doc, error: 'Offsets must be finite and scaleMultiplier must be positive.' };
      }
      const keyframes = clip.keyframes ?? [];
      if (!keyframes.length) keyframes.push({ id: uid('kf'), time: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
      for (const keyframe of keyframes) {
        keyframe.x += xOffset;
        keyframe.y += yOffset;
        keyframe.scale = Math.max(0.1, Math.min(4, keyframe.scale * scaleMultiplier));
      }
      clip.keyframes = keyframes;
      return { ok: true, tool: toolName, document: next, data: { clipId: clip.id, keyframesUpdated: keyframes.length, xOffset, yOffset, scaleMultiplier } };
    }
    case 'create_animation_sequence': {
      let track = next.project.tracks.find(t => t.kind === 'character');
      if (!track) {
        track = { id: uid('track'), name: 'Characters', kind: 'character', clips: [] };
        next.project.tracks.push(track);
      }
      const duration = Math.max(0.5, Number(args.duration));
      const clip: import('./types').Clip = {
        id: uid('char-clip'),
        name: String(args.name),
        start: Math.max(0, Number(args.start)),
        duration,
        color: '#8058b8',
        keyframes: createExtendedMotionKeyframes(duration, (args.preset as ExtendedMotionPreset) ?? 'idle'),
      };
      const rigPreset = String(args.preset ?? 'idle') as RigMotionPreset;
      if (['idle','walk','run','jump','talk','listen','laugh','cry','dance','wave','point','surprised'].includes(rigPreset)) {
        const rig = createRigMotionKeyframes(duration, rigPreset);
        clip.boneKeyframes = rig.bones;
        clip.facialKeyframes = rig.facial;
      }
      track.clips.push(clip);
      return { ok: true, tool: toolName, document: next, data: clip };
    }
    case 'set_camera_movement': {
      const scene = next.scenes.find(s => s.id === String(args.sceneId));
      const shot = scene?.shots.find(sh => sh.id === String(args.shotId));
      if (!shot) return { ok: false, tool: toolName, document: doc, error: `Shot "${args.shotId}" not found.` };
      if (args.reset === true) shot.cameraKeyframes = [];
      const time = Number(args.time);
      if (!Number.isFinite(time) || time < 0 || time > shot.duration) {
        return { ok: false, tool: toolName, document: doc, error: 'Camera keyframe time must be within the shot duration.' };
      }
      shot.cameraKeyframes = shot.cameraKeyframes.filter(keyframe => Math.abs(keyframe.time - time) > 0.0001);
      shot.cameraKeyframes.push({
        id: uid('cam'),
        time,
        x: Number(args.x ?? 0),
        y: Number(args.y ?? 0),
        zoom: Number(args.zoom ?? 1),
        rotation: Number(args.rotation ?? 0),
        shake: Number(args.shake ?? 0),
        depthOfField: Number(args.depthOfField ?? 0),
      });
      shot.cameraKeyframes.sort((a, b) => a.time - b.time);
      return { ok: true, tool: toolName, document: next, data: shot.cameraKeyframes };
    }
    case 'preview_animation':
      return { ok: true, tool: toolName, document: doc, data: renderAnimationPreview(doc, {
        time: args.time === undefined ? undefined : Number(args.time),
        start: args.start === undefined ? undefined : Number(args.start),
        end: args.end === undefined ? undefined : Number(args.end),
        fps: args.fps === undefined ? undefined : Number(args.fps),
        maxFrames: args.maxFrames === undefined ? undefined : Number(args.maxFrames),
      }) };

    case 'add_dialogue': {
      const start = Number(args.start ?? 0);
      const duration = Number(args.duration ?? 3);
      const text = String(args.text);
      const line = {
        id: uid('dlg'),
        characterId: String(args.characterId),
        text,
        start,
        duration,
        emotion: (args.emotion as ExpressionName) ?? 'neutral',
        voiceProfileId: next.voiceProfiles[0]?.id ?? 'voice-narrator',
        lipSync: generateLipSyncCues(text, start, duration),
      };
      next.dialogue.push(line);
      const character = next.characters.find(item => item.id === line.characterId);
      upsertTimelineClip('voice', 'Dialogue', {
        id: line.id,
        name: character ? `${character.name}: ${text}` : text,
        start,
        duration,
        color: '#ad7a3d',
      });
      // Convert phoneme timing into facial channels on every overlapping
      // character clip, so the renderer animates the mouth during playback.
      if (character) {
        const characterTrack = next.project.tracks.find(track => track.kind === 'character');
        for (const charClip of characterTrack?.clips.filter(c => c.name === character.name && c.start < start + duration && c.start + c.duration > start) ?? []) {
          const cues = line.lipSync.map(cue => ({
            id: uid('lip'),
            time: Math.max(0, cue.time - charClip.start),
            easing: 'linear' as const,
            state: {
              viseme: cue.viseme,
              mouthOpen: cue.viseme === 'rest' || cue.viseme === 'M' ? 0.04 : cue.intensity,
              jawDrop: cue.viseme === 'A' || cue.viseme === 'O' ? cue.intensity * 0.7 : cue.intensity * 0.25,
            },
          })).filter(frame => frame.time <= charClip.duration);
          charClip.facialKeyframes = [...(charClip.facialKeyframes ?? []), ...cues].sort((a,b)=>a.time-b.time);
        }
      }
      return { ok: true, tool: toolName, document: next, data: line };
    }
    case 'assign_voice': {
      const ch = next.characters.find(c => c.id === String(args.characterId));
      if (!ch) return { ok: false, tool: toolName, document: doc, error: `Character "${args.characterId}" not found.` };
      ch.voiceProfileId = String(args.voiceProfileId);
      return { ok: true, tool: toolName, document: next, data: ch };
    }
    case 'generate_lip_sync': {
      const line = next.dialogue.find(d => d.id === String(args.dialogueId));
      if (!line) return { ok: false, tool: toolName, document: doc, error: `Dialogue "${args.dialogueId}" not found.` };
      line.lipSync = generateLipSyncCues(line.text, line.start, line.duration);
      return { ok: true, tool: toolName, document: next, data: line.lipSync };
    }
    case 'add_sound_effect':
    case 'add_music_track': {
      const kind = toolName === 'add_sound_effect' ? 'sfx' : 'music';
      let track = next.project.tracks.find(t => t.kind === kind);
      if (!track) {
        track = { id: uid(kind), name: kind === 'sfx' ? 'Sound effects' : 'Music', kind, clips: [] };
        next.project.tracks.push(track);
      }
      const clip = { id: uid(kind), name: String(args.name), start: Number(args.start), duration: Number(args.duration), color: kind === 'sfx' ? '#9a7b3d' : '#39836b' };
      track.clips.push(clip);
      return { ok: true, tool: toolName, document: next, data: clip };
    }
    case 'synchronize_audio': {
      const issues = validateStudioDocument(next).filter(i => i.targetType === 'audio');
      return { ok: true, tool: toolName, document: next, data: { issues } };
    }

    case 'create_storyboard': {
      const board = next.scenes.map(s => ({ sceneId: s.id, title: s.title, shots: s.shots.map(sh => ({ id: sh.id, title: sh.title, duration: sh.duration, shotType: sh.shotType })) }));
      return { ok: true, tool: toolName, document: next, data: board };
    }
    case 'generate_scene_breakdown': {
      const breakdown = next.scenes.map(s => ({ id: s.id, title: s.title, location: s.location, characters: s.characterIds.length, shots: s.shots.length, props: s.props.length }));
      return { ok: true, tool: toolName, document: next, data: breakdown };
    }
    case 'validate_scene': {
      const issues = validateStudioDocument(next);
      const filtered = typeof args.sceneId === 'string' ? issues.filter(i => i.targetId === args.sceneId) : issues;
      return { ok: true, tool: toolName, document: next, data: { valid: !filtered.some(i => i.severity === 'error'), issues: filtered } };
    }
    case 'render_scene':
    case 'render_sequence':
    case 'export_movie': {
      const scope: RenderJob['scope'] = toolName === 'render_scene' ? 'scene' : toolName === 'render_sequence' ? 'sequence' : 'movie';
      const targetId = typeof args.sceneId === 'string' ? args.sceneId : typeof args.sequenceId === 'string' ? args.sequenceId : undefined;
      const sceneClip = scope === 'scene' && targetId
        ? next.project.tracks.find(track => track.kind === 'video')?.clips.find(clip => clip.id === targetId)
        : undefined;
      if (scope === 'scene' && !sceneClip) {
        return { ok: false, tool: toolName, document: doc, error: `Scene timeline clip "${targetId}" was not found.` };
      }
      const renderDuration = sceneClip?.duration ?? next.project.duration;
      const totalFrames = Math.max(1, Math.round(renderDuration * next.renderSettings.fps));
      const requestedFormat = args.format === 'mp4' || args.format === 'webm'
        ? args.format
        : next.renderSettings.format;
      const job: RenderJob = {
        id: uid('render'),
        scope,
        targetId,
        format: requestedFormat,
        status: 'queued',
        progress: 0,
        framesRendered: 0,
        totalFrames,
        updatedAt: new Date().toISOString(),
      };
      next.renderJobs.push(job);
      return { ok: true, tool: toolName, document: next, data: job };
    }
    case 'get_render_status': {
      const data = typeof args.jobId === 'string' ? next.renderJobs.find(j => j.id === args.jobId) ?? null : next.renderJobs;
      return { ok: true, tool: toolName, document: next, data };
    }
    default:
      return { ok: false, tool: toolName, document: doc, error: `Unhandled tool: "${toolName}"` };
  }
}
