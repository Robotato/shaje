import { curvesToFrames, type SyllableCurves } from '../../src/engine/curves.ts';
import { renderConsonantNoise } from '../../src/engine/consonant-noise.ts';
import type { Performance } from '../../src/engine/performer.ts';
import { arrangeSpeech, readAloud, type Speech, type TimedSyllable } from '../../src/engine/speech.ts';
import { readEnglish, renderPlan } from '../../src/engine/text-engine.ts';
import { SAMPLE_RATE } from '../../src/engine/timing.ts';
import type { VoiceSettings } from '../../src/engine/voice.ts';

export const TEST_VOICE: VoiceSettings = { size: 0.4, weight: 0.45, pitch: 175, melody: 1 };
export const TEST_SPEED = 0.85;

/** Syllables for a phrase with no punctuation inside it. */
export const timedSyllables = (text: string): TimedSyllable[] =>
  readEnglish(text).flat().map(syllable => ({ ...syllable, length: 1, silenceAfter: null, ending: 'none' }));

export const speak = (syllables: TimedSyllable[], speed = TEST_SPEED): Speech => arrangeSpeech(readAloud(syllables, speed), syllables);

export function performanceOf(speech: Speech, curves: SyllableCurves[] = speech.times.map(() => ({})), nodeId = 'n0001'): Performance {
  return {
    nodeId,
    frames: speech.frames,
    curves: curvesToFrames(curves, speech.times, speech.frames.length),
    noise: renderConsonantNoise(speech.plan, renderPlan),
  };
}

/** The first index at which two recordings differ, or -1. Much faster than comparing arrays with expect. */
export function firstDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}

/** Average level in decibels between two times. */
export function levelDb(samples: Float32Array, start: number, end: number): number {
  const part = samples.subarray(Math.round(start * SAMPLE_RATE), Math.round(end * SAMPLE_RATE));
  return 10 * Math.log10(part.reduce((sum, x) => sum + x * x, 0) / part.length + 1e-20);
}
