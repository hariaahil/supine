/**
 * Autonomous AI Animation Director & Production State Machine.
 *
 * Converts a natural-language episode prompt such as:
 *   "Create a funny 5-minute Akbar and Birbal episode in Telugu."
 * into a structured production blueprint (characters, environments, scenes,
 * shots, camera plans, dialogue with lip-sync cues) and tracks resumable
 * production stages without regenerating already-completed stages.
 */

import { generateLipSyncCues } from './lipSyncEngine';
import type { ExpressionName, LipSyncCue, ShotType } from './types';

export type ProductionStageId =
  | 'planning'
  | 'character-prep'
  | 'background-prep'
  | 'storyboard'
  | 'animation'
  | 'frame-rendering'
  | 'audio'
  | 'compositing'
  | 'qa'
  | 'final-export';

export type ProductionStageStatus = 'pending' | 'in-progress' | 'completed' | 'failed';

export interface ProductionStage {
  id: ProductionStageId;
  label: string;
  status: ProductionStageStatus;
  error?: string;
  updatedAt?: string;
}

export interface DirectedShot {
  id: string;
  sceneId: string;
  shotType: ShotType;
  startTime: number;
  duration: number;
  cameraAction: 'static' | 'pan' | 'zoom' | 'tracking';
  speaker?: string;
  expression: ExpressionName;
  dialogueText: string;
  lipSync: LipSyncCue[];
}

export interface DirectedScene {
  id: string;
  title: string;
  backgroundId: 'palace-court' | 'rooftop-kitchen' | 'village-square' | 'royal-garden';
  timeOfDay: 'day' | 'sunset' | 'night';
  duration: number;
  shots: DirectedShot[];
}

export interface EpisodeProductionPlan {
  id: string;
  prompt: string;
  title: string;
  language: 'te' | 'en';
  durationSeconds: number;
  fps: 24 | 30 | 60;
  totalFrames: number;
  resolution: { width: number; height: number };
  characters: Array<{ id: string; name: string; role: string }>;
  scenes: DirectedScene[];
  stages: ProductionStage[];
}

const ORDERED_STAGES: Array<{ id: ProductionStageId; label: string }> = [
  { id: 'planning', label: 'Planning & Screenplay' },
  { id: 'character-prep', label: 'Character Model Preparation' },
  { id: 'background-prep', label: 'Background & Environment Setup' },
  { id: 'storyboard', label: 'Storyboard & Shot List' },
  { id: 'animation', label: 'Skeletal & Facial Animation' },
  { id: 'frame-rendering', label: 'Binary Raster Frame Rendering' },
  { id: 'audio', label: 'Dialogue, Music & SFX' },
  { id: 'compositing', label: 'Compositing & VFX' },
  { id: 'qa', label: 'Visual Frame-by-Frame QA' },
  { id: 'final-export', label: 'Final Video Export' },
];

export function createProductionStages(): ProductionStage[] {
  return ORDERED_STAGES.map(s => ({ id: s.id, label: s.label, status: 'pending' }));
}

export function advanceProductionStage(
  plan: EpisodeProductionPlan,
  stageId: ProductionStageId,
  status: ProductionStageStatus,
  error?: string,
): EpisodeProductionPlan {
  return {
    ...plan,
    stages: plan.stages.map(s =>
      s.id === stageId
        ? { ...s, status, error, updatedAt: new Date().toISOString() }
        : s,
    ),
  };
}

/**
 * Returns the first non-completed stage so failed or interrupted productions
 * can resume cleanly without regenerating completed stages.
 */
export function getNextResumableStage(plan: EpisodeProductionPlan): ProductionStage | null {
  return plan.stages.find(s => s.status !== 'completed') ?? null;
}

function parseDurationSeconds(prompt: string): number {
  const minMatch = prompt.match(/(\d+)\s*-?\s*(?:min|minute)/i);
  if (minMatch) return Math.max(30, Math.min(1200, Number(minMatch[1]) * 60));
  const secMatch = prompt.match(/(\d+)\s*-?\s*(?:sec|second)/i);
  if (secMatch) return Math.max(5, Math.min(1200, Number(secMatch[1])));
  return 300; // default 5 minutes
}

/**
 * Converts a natural-language request into a structured episode production plan.
 */
export function directEpisodeFromPrompt(
  prompt: string,
  options: { fps?: 24 | 30 | 60; width?: number; height?: number } = {},
): EpisodeProductionPlan {
  const isTelugu = /telugu|తెలుగు/i.test(prompt);
  const isAkbarBirbal = /akbar|birbal|అక్బర్|బీర్బల్/i.test(prompt);
  const durationSeconds = parseDurationSeconds(prompt);
  const fps = options.fps ?? 24;
  const language: 'te' | 'en' = isTelugu ? 'te' : 'en';

  const characters = isAkbarBirbal
    ? [
        { id: 'akbar', name: 'Emperor Akbar', role: 'Monarch' },
        { id: 'birbal', name: 'Birbal', role: 'Witty Advisor' },
      ]
    : [
        { id: 'bolt', name: 'Bolt', role: 'Energetic Courier' },
        { id: 'miso', name: 'Miso', role: 'Chef Cat' },
      ];

  const sceneCount = Math.max(2, Math.min(6, Math.round(durationSeconds / 60)));
  const sceneDur = durationSeconds / sceneCount;
  const scenes: DirectedScene[] = [];

  for (let i = 0; i < sceneCount; i += 1) {
    const shotDur = sceneDur / 2;
    const text1 = language === 'te'
      ? (isAkbarBirbal ? 'బీర్బల్, ఈ సమస్యకు సమాధానం ఏమిటి?' : 'రండి, మనం కొత్త సాహసం చేద్దాం!')
      : (isAkbarBirbal ? 'Birbal, what is your clever answer to this riddle?' : 'Come on, let us start this adventure!');
    const text2 = language === 'te'
      ? (isAkbarBirbal ? 'మహారాజా, సమాధానం చాలా సులభం!' : 'అరెరే, ఇది చాలా ఫన్నీగా ఉంది!')
      : (isAkbarBirbal ? 'Your Majesty, the answer is wonderfully simple!' : 'Oh no, that was hilarious!');

    scenes.push({
      id: `scene-${i + 1}`,
      title: isAkbarBirbal ? `Royal Court Scene ${i + 1}` : `Episode Scene ${i + 1}`,
      backgroundId: isAkbarBirbal ? 'palace-court' : 'rooftop-kitchen',
      timeOfDay: i === sceneCount - 1 ? 'sunset' : 'day',
      duration: Number(sceneDur.toFixed(2)),
      shots: [
        {
          id: `scene-${i + 1}-shot-1`,
          sceneId: `scene-${i + 1}`,
          shotType: 'wide',
          startTime: 0,
          duration: Number(shotDur.toFixed(2)),
          cameraAction: 'pan',
          speaker: characters[0].id,
          expression: 'thinking',
          dialogueText: text1,
          lipSync: generateLipSyncCues(text1, 0, Math.min(4, shotDur), { language }),
        },
        {
          id: `scene-${i + 1}-shot-2`,
          sceneId: `scene-${i + 1}`,
          shotType: 'close-up',
          startTime: Number(shotDur.toFixed(2)),
          duration: Number(shotDur.toFixed(2)),
          cameraAction: 'zoom',
          speaker: characters[1].id,
          expression: 'happy',
          dialogueText: text2,
          lipSync: generateLipSyncCues(text2, shotDur, Math.min(4, shotDur), { language }),
        },
      ],
    });
  }

  return {
    id: `ep-${Date.now()}`,
    prompt,
    title: isAkbarBirbal
      ? (language === 'te' ? 'అక్బర్ మరియు బీర్బల్ కథ' : 'The Wit of Akbar and Birbal')
      : 'FrameForge Original Cartoon Episode',
    language,
    durationSeconds,
    fps,
    totalFrames: durationSeconds * fps,
    resolution: { width: options.width ?? 1920, height: options.height ?? 1080 },
    characters,
    scenes,
    stages: createProductionStages(),
  };
}
