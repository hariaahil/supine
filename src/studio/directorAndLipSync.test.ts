import { describe, expect, it } from 'vitest';
import {
  ENVIRONMENT_PALETTES,
  advanceProductionStage,
  detectDialogueLanguage,
  directEpisodeFromPrompt,
  generateMultilingualLipSyncCues,
  getNextResumableStage,
  sampleVisemeCueAtTime,
} from './index';

describe('AI Animation Director & Telugu/English lip-sync', () => {
  it('plans a 5-minute Telugu Akbar and Birbal episode with structured scenes and shots', () => {
    const plan = directEpisodeFromPrompt(
      'Create a funny 5-minute Akbar and Birbal episode in Telugu.',
    );
    expect(plan.language).toBe('te');
    expect(plan.durationSeconds).toBe(300);
    expect(plan.fps).toBe(24);
    expect(plan.totalFrames).toBe(7200);
    expect(plan.characters.map(c => c.id)).toEqual(['akbar', 'birbal']);
    expect(plan.scenes.length).toBeGreaterThanOrEqual(4);
    expect(plan.scenes[0].backgroundId).toBe('palace-court');
    expect(plan.scenes[0].shots[0].lipSync.length).toBeGreaterThan(0);
    expect(plan.stages).toHaveLength(10);
  });

  it('supports resumable production state machine progression after failure', () => {
    let plan = directEpisodeFromPrompt('Create a 2-minute English cartoon.');
    expect(getNextResumableStage(plan)?.id).toBe('planning');

    plan = advanceProductionStage(plan, 'planning', 'completed');
    plan = advanceProductionStage(plan, 'character-prep', 'completed');
    plan = advanceProductionStage(plan, 'background-prep', 'failed', 'Temporary timeout');
    expect(getNextResumableStage(plan)?.id).toBe('background-prep');
    expect(getNextResumableStage(plan)?.error).toBe('Temporary timeout');

    plan = advanceProductionStage(plan, 'background-prep', 'completed');
    expect(getNextResumableStage(plan)?.id).toBe('storyboard');
  });

  it('generates timed phoneme-to-viseme cues for Telugu and English dialogue', () => {
    expect(detectDialogueLanguage('మహారాజా, నమస్కారం!')).toBe('te');
    expect(detectDialogueLanguage('Hello Your Majesty')).toBe('en');

    const teCues = generateMultilingualLipSyncCues('మహారాజా, నమస్కారం!', 0, 2.5);
    expect(teCues.length).toBeGreaterThan(4);
    expect(teCues.some(c => c.viseme === 'M')).toBe(true);
    expect(teCues.some(c => c.viseme === 'A')).toBe(true);

    const active = sampleVisemeCueAtTime(teCues, teCues[0].time + 0.01);
    expect(active.viseme).toBe(teCues[0].viseme);
  });

  it('provides distinct day, sunset, and night environment palettes', () => {
    expect(ENVIRONMENT_PALETTES.day.skyTop).not.toBe(ENVIRONMENT_PALETTES.night.skyTop);
    expect(ENVIRONMENT_PALETTES.sunset.skyBottom).not.toBe(ENVIRONMENT_PALETTES.day.skyBottom);
  });
});
