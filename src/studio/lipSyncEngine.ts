/**
 * Phoneme-to-viseme lip-sync engine supporting English and Telugu dialogue.
 *
 * Converts dialogue lines into timed `LipSyncCue[]` arrays with natural
 * syllable pacing, pauses, and mouth-open intensity so characters never
 * mechanically flap their mouths. Zero external paid APIs required.
 */

import type { LipSyncCue, Viseme } from './types';

export type SupportedLanguage = 'en' | 'te' | 'hi' | 'auto';

function mapCharToViseme(ch: string): Viseme {
  const c = ch.toLowerCase();
  // Telugu vowel & consonant ranges (Unicode U+0C00–U+0C7F)
  if ('అఆ'.includes(c) || c === '\u0C3E') return 'A';
  if ('ఎఏఐ'.includes(c) || c === '\u0C46' || c === '\u0C47' || c === '\u0C48') return 'E';
  if ('ఇఈ'.includes(c) || c === '\u0C3F' || c === '\u0C40') return 'I';
  if ('ఒఓఔ'.includes(c) || c === '\u0C4A' || c === '\u0C4B' || c === '\u0C4C') return 'O';
  if ('ఉఊ'.includes(c) || c === '\u0C41' || c === '\u0C42') return 'U';
  if ('పఫబభమ'.includes(c)) return 'M';
  if ('లళ'.includes(c)) return 'L';
  if ('తథదధ'.includes(c)) return 'TH';
  if ('శషస'.includes(c)) return 'SH';

  // English / Latin fallback
  if ('a'.includes(c)) return 'A';
  if ('e'.includes(c)) return 'E';
  if ('iy'.includes(c)) return 'I';
  if ('o'.includes(c)) return 'O';
  if ('uw'.includes(c)) return 'U';
  if ('mbp'.includes(c)) return 'M';
  if ('fv'.includes(c)) return 'F';
  if ('l'.includes(c)) return 'L';
  if ('sz'.includes(c)) return 'SH';
  if ('td'.includes(c)) return 'TH';
  return 'rest';
}

export function detectDialogueLanguage(text: string): 'te' | 'en' {
  return /[\u0C00-\u0C7F]/.test(text) ? 'te' : 'en';
}

/**
 * Generates timed viseme cues for a spoken line of dialogue in English or Telugu.
 */
export function generateLipSyncCues(
  text: string,
  startTime: number,
  duration: number,
  options: { language?: SupportedLanguage; baseIntensity?: number } = {},
): LipSyncCue[] {
  const trimmed = text.trim();
  if (!trimmed || duration <= 0) return [];

  const tokens = Array.from(trimmed).filter(ch => !/[\u0C4D]/.test(ch)); // skip virama
  const step = duration / Math.max(1, tokens.length);
  const baseIntensity = Math.max(0.2, Math.min(1, options.baseIntensity ?? 0.78));
  const cues: LipSyncCue[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const ch = tokens[i];
    const time = Number((startTime + i * step).toFixed(4));
    if (/\s|[.,!?;:]/.test(ch)) {
      cues.push({
        time,
        duration: Number(step.toFixed(4)),
        viseme: 'rest',
        phoneme: ch === ' ' ? 'pause' : ch,
        intensity: 0.05,
      });
      continue;
    }

    const viseme = mapCharToViseme(ch);
    // Merge consecutive identical visemes to avoid jittery mouth snapping
    const prev = cues[cues.length - 1];
    if (prev && prev.viseme === viseme && viseme !== 'rest') {
      prev.duration = Number((prev.duration + step).toFixed(4));
      prev.phoneme += ch;
      continue;
    }

    cues.push({
      time,
      duration: Number(step.toFixed(4)),
      viseme,
      phoneme: ch,
      intensity: viseme === 'rest' ? 0.15 : baseIntensity,
    });
  }

  return cues;
}

/**
 * Samples the active viseme cue at a given timestamp `t`.
 */
export function sampleVisemeAtTime(cues: LipSyncCue[], time: number): LipSyncCue {
  for (const cue of cues) {
    if (time >= cue.time && time < cue.time + cue.duration) {
      return cue;
    }
  }
  return { time, duration: 0, viseme: 'rest', phoneme: '', intensity: 0 };
}
