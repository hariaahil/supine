import type { StudioProject, Track, Clip } from '../project';
import type { TransformKeyframe } from '../animation';

export type AspectRatio = '16:9' | '9:16' | '1:1';
export type ResolutionPreset = '720p' | '1080p' | '1440p' | '4k';
export type ExportFormat = 'webm' | 'mp4';

export type ExpressionName =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'surprised'
  | 'scared'
  | 'thinking'
  | 'laughing'
  | 'crying';

export type Viseme = 'rest' | 'A' | 'E' | 'I' | 'O' | 'U' | 'M' | 'F' | 'L' | 'TH' | 'SH';

export type BoneId =
  | 'root'
  | 'hips'
  | 'torso'
  | 'neck'
  | 'head'
  | 'armL'
  | 'forearmL'
  | 'handL'
  | 'armR'
  | 'forearmR'
  | 'handR'
  | 'legL'
  | 'shinL'
  | 'footL'
  | 'legR'
  | 'shinR'
  | 'footR';

export interface Bone {
  id: BoneId;
  name: string;
  parentId: BoneId | null;
  x: number;
  y: number;
  length: number;
  angle: number;
  ikEnabled?: boolean;
  ikTarget?: { x: number; y: number };
}

export interface FacialRigState {
  blink: number;
  eyeDirX: number;
  eyeDirY: number;
  browLeft: number;
  browRight: number;
  mouthOpen: number;
  mouthSmile: number;
  viseme: Viseme;
  jawDrop: number;
  headTilt: number;
}

export interface CharacterRig {
  preset: 'humanoid' | 'quadruped' | 'chibi' | 'custom';
  bones: Bone[];
  facial: FacialRigState;
}

export interface CostumeVariant {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  description?: string;
}

export interface CharacterAsset {
  id: string;
  name: string;
  role?: string;
  personality?: string;
  relationships?: Record<string, string>;
  voiceProfileId?: string;
  costumes: CostumeVariant[];
  activeCostumeId: string;
  views: {
    front?: string;
    side?: string;
    back?: string;
    turnaround?: string;
  };
  rig: CharacterRig;
  expression: ExpressionName;
  pose: string;
  version: number;
  tags: string[];
}

export interface LipSyncCue {
  time: number;
  duration: number;
  viseme: Viseme;
  phoneme: string;
  intensity: number;
}

export interface DialogueLine {
  id: string;
  characterId: string;
  text: string;
  start: number;
  duration: number;
  emotion: ExpressionName;
  voiceProfileId: string;
  lipSync: LipSyncCue[];
}

export interface VoiceProfile {
  id: string;
  name: string;
  pitch: number;
  rate: number;
  lang: string;
  tone: string;
}

export type ShotType =
  | 'establishing'
  | 'wide'
  | 'medium'
  | 'close-up'
  | 'over-the-shoulder'
  | 'two-shot';

export type CameraTransition = 'cut' | 'fade' | 'dissolve' | 'wipe';

export interface CameraKeyframe {
  id: string;
  time: number;
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  shake: number;
  depthOfField: number;
}

export interface PropInstance {
  id: string;
  name: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  assetId?: string;
  attachedToCharacterId?: string;
  physics?: { gravity?: number; bounce?: number; friction?: number };
}

export type VfxType =
  | 'smoke'
  | 'fire'
  | 'rain'
  | 'snow'
  | 'wind'
  | 'dust'
  | 'sparks'
  | 'explosion'
  | 'water'
  | 'glow'
  | 'speed-lines'
  | 'impact'
  | 'magic';

export interface VfxLayer {
  id: string;
  type: VfxType;
  start: number;
  duration: number;
  intensity: number;
  color?: string;
}

export interface ShotSpec {
  id: string;
  sceneId: string;
  title: string;
  description: string;
  duration: number;
  start: number;
  shotType: ShotType;
  characterIds: string[];
  dialogueIds: string[];
  animationNotes: string;
  cameraDirection: string;
  cameraKeyframes: CameraKeyframe[];
  transition: CameraTransition;
  approved: boolean;
  thumbnail?: string;
}

export type EnvironmentTime = 'day' | 'sunset' | 'night' | 'dawn';
export type EnvironmentSetting = 'exterior' | 'interior';

export interface SceneSpec {
  id: string;
  actId: string;
  sequenceId?: string;
  title: string;
  location: string;
  setting: EnvironmentSetting;
  timeOfDay: EnvironmentTime;
  weather: 'clear' | 'rain' | 'snow' | 'fog' | 'wind';
  backgroundAssetId?: string;
  /** Ordered full-frame image sequence, keyed by scene-local seconds. */
  frameSequence?: Array<{ time: number; assetId: string }>;
  parallaxLayers: Array<{ id: string; depth: number; color: string; assetId?: string }>;
  props: PropInstance[];
  vfx: VfxLayer[];
  characterIds: string[];
  shots: ShotSpec[];
  continuityNotes?: string;
  status: 'planned' | 'in-progress' | 'validated' | 'rendered';
}

export interface ActSpec {
  id: string;
  title: string;
  summary: string;
  sceneIds: string[];
}

export interface ScreenplaySpec {
  logline: string;
  genre: string;
  acts: ActSpec[];
  rawText: string;
}

export type VisualAssetStatus = 'planned' | 'generating' | 'ready' | 'failed' | 'needs-review';
export type VisualAssetProvider = 'manual' | 'higgsfield' | 'openai' | 'custom';

export interface VisualAssetMetadata {
  status?: VisualAssetStatus;
  provider?: VisualAssetProvider;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  storageKey?: string;
  sourceAssetIds?: string[];
  generationJobId?: string;
  error?: string;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AssetItem {
  id: string;
  name: string;
  category: 'character' | 'background' | 'prop' | 'animation' | 'sound' | 'music' | 'voice';
  tags: string[];
  version: number;
  /** Legacy/local import support. New generated binaries should use durable URLs. */
  dataUrl?: string;
  /** Durable image URL or provider result URL. */
  url?: string;
  metadata?: VisualAssetMetadata & Record<string, unknown>;
}

export interface RenderSettings {
  fps: 12 | 24 | 30 | 60;
  resolution: ResolutionPreset;
  aspectRatio: AspectRatio;
  format: ExportFormat;
}

export interface RenderJob {
  id: string;
  scope: 'shot' | 'scene' | 'sequence' | 'movie';
  targetId?: string;
  format?: ExportFormat;
  status: 'queued' | 'rendering' | 'completed' | 'failed' | 'paused';
  progress: number;
  framesRendered: number;
  totalFrames: number;
  error?: string;
  outputUrl?: string;
  updatedAt: string;
}

export interface StudioDocument {
  project: StudioProject;
  screenplay: ScreenplaySpec;
  characters: CharacterAsset[];
  voiceProfiles: VoiceProfile[];
  dialogue: DialogueLine[];
  scenes: SceneSpec[];
  assets: AssetItem[];
  renderSettings: RenderSettings;
  renderJobs: RenderJob[];
  historyMeta: {
    savedAt: string;
    autosaveEnabled: boolean;
    version: number;
  };
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code: string;
  message: string;
  targetType: 'project' | 'character' | 'scene' | 'shot' | 'clip' | 'audio' | 'asset';
  targetId?: string;
}

export type { StudioProject, Track, Clip, TransformKeyframe };
