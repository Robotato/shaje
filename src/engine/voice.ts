// The voiced part of speech, performed live by klatt-syn one 10 ms frame at a time.
//
// This file must stay free of klatt-lf-synth: it runs inside the AudioWorklet, which cannot load WebAssembly easily.
import { Generator, type FrameParms } from 'klatt-syn';
import loudnessTable from './data/loudness.json';
import { randomFromText } from './seeded-random.ts';
import { SAMPLE_RATE } from './timing.ts';

/** The settings a person can change while the voice is speaking. */
export interface VoiceSettings {
  /** 0 = small vocal tract, 1 = large. */
  size: number;
  /** 0 = light vocal folds, 1 = heavy. */
  weight: number;
  /** Middle of the speaking range, in Hz. */
  pitch: number;
  /** How far pitch moves: 0 = monotone, 1 = as the engine reads it, 2 = exaggerated. */
  melody: number;
}

/** What the text asks of the voice during one 10 ms frame. Rounded, because the engine was tuned that way. */
export interface VoiceFrame {
  /** Pitch relative to the middle of the range, in thousandths. */
  pitch: number;
  /** All levels are percentages. */
  voicing: number;
  formant1: number;
  formant2: number;
  formant3: number;
  formant4: number;
  nasality: number;
  nasalZeroHz: number;
  breath: number;
  laterality: number;
}

/** The user's and effects' changes to one frame, added to the voice settings. */
export interface FrameOffsets {
  /** Semitones. */
  pitch: number;
  /** Decibels. */
  loudness: number;
  /** Fractions of the slider. */
  weight: number;
  size: number;
}

// Vocal tract length relative to the voice the text engine models. Chosen by ear, not measured.
const SMALLEST_TRACT = 0.86;
const LARGEST_TRACT = 1.3;
const NASAL_POLE_HZ = 270;
const LOWEST_PITCH_HZ = 40;
const HIGHEST_PITCH_HZ = 800;
const SILENT_DB = -99;

export const tractScale = (size: number) => SMALLEST_TRACT * Math.pow(LARGEST_TRACT / SMALLEST_TRACT, size);
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export const decibelsToGain = (decibels: number) => Math.pow(10, decibels / 20);

/**
 * Correction that keeps volume steady as size and weight change, so they alter tone more than loudness.
 * The table is 5 by 5, measured by line-reading/scripts/calibrate-loudness.mjs. Rows are weight, columns are size.
 */
export function loudnessCorrectionDb(size: number, weight: number): number {
  const last = loudnessTable.length - 1;
  const row = Math.min(last - 1, Math.floor(weight * last));
  const column = Math.min(last - 1, Math.floor(size * last));
  const down = weight * last - row;
  const across = size * last - column;
  const blendRow = (r: number) => (1 - across) * loudnessTable[r][column] + across * loudnessTable[r][column + 1];
  return (1 - down) * blendRow(row) + down * blendRow(row + 1);
}

/** Combines the text's frame, the voice settings and the offsets. Limits are applied here and nowhere earlier. */
export function frameParameters(frame: VoiceFrame, voice: VoiceSettings, offsets: FrameOffsets): FrameParms {
  const weight = clamp(voice.weight + offsets.weight, 0, 1);
  const size = clamp(voice.size + offsets.size, 0, 1);
  const relativePitch = Math.pow(frame.pitch / 1000, voice.melody);
  const pitchHz = voice.pitch * Math.pow(2, offsets.pitch / 12) * relativePitch;

  const lightness = 1 - weight;
  const formantScale = 1 / tractScale(size);
  const isVoiced = frame.voicing > 1;
  const voicingDb = isVoiced ? 20 * Math.log10(frame.voicing / 100) : SILENT_DB;
  const nasality = frame.nasality / 100;
  // Light voices leak a little air. Sounds like H bring their own breath.
  const leakedBreathDb = isVoiced ? -46 + 18 * lightness + voicingDb : SILENT_DB;
  const spokenBreathDb = frame.breath > 1 ? -12 + 20 * Math.log10(frame.breath / 100) : SILENT_DB;

  return {
    duration: 1,
    f0: clamp(pitchHz, LOWEST_PITCH_HZ, HIGHEST_PITCH_HZ),
    flutterLevel: 0.15,
    openPhaseRatio: 0.36 + 0.54 * lightness, // heavy folds stay closed longer
    tiltDb: 20 * Math.pow(lightness, 1.3), // light folds lose their upper harmonics
    breathinessDb: SILENT_DB,
    gainDb: loudnessCorrectionDb(size, weight) + offsets.loudness + 4.5 * nasality + (1.95 * frame.laterality) / 100,
    agcRmsLevel: 0,
    // The nasal pole and zero cancel when nasality is 0, and separate as it rises.
    nasalFormantFreq: NASAL_POLE_HZ * formantScale,
    nasalFormantBw: 100,
    nasalAntiformantFreq: (NASAL_POLE_HZ + (frame.nasalZeroHz - NASAL_POLE_HZ) * nasality) * formantScale,
    nasalAntiformantBw: 100,
    oralFormantFreq: [frame.formant1, frame.formant2, frame.formant3, frame.formant4, 4700, 5500].map(f => f * formantScale),
    oralFormantBw: [80 + 92 * nasality, 100 + 56 * nasality, 150 + 42 * nasality, 220 + 36 * nasality, 300, 400],
    cascadeEnabled: true,
    cascadeVoicingDb: voicingDb,
    cascadeAspirationDb: Math.max(leakedBreathDb, spokenBreathDb),
    cascadeAspirationMod: isVoiced ? 0.5 : 0,
    // Consonants come from pre-rendered noise instead of the parallel branch.
    parallelEnabled: false,
    parallelVoicingDb: SILENT_DB,
    parallelAspirationDb: SILENT_DB,
    parallelAspirationMod: 0.5,
    fricationDb: SILENT_DB,
    fricationMod: 0.5,
    parallelBypassDb: SILENT_DB,
    nasalFormantDb: NaN,
    oralFormantDb: [0, 0, 0, 0, 0, 0],
  };
}

const NATURAL_GLOTTAL_SOURCE = 1;

/**
 * A voice whose noise and pitch flutter depend only on the node ID, so a line renders the same every time.
 * Make a new one at the start of every render, including each pass of a loop: besides its random numbers, a
 * Generator carries filter and timing state over from what it last played.
 */
export function createVoice(nodeId: string): Generator {
  const random = randomFromText(nodeId);
  let wasUsed = false;
  const voice = new Generator({
    sampleRate: SAMPLE_RATE,
    glottalSourceType: NATURAL_GLOTTAL_SOURCE,
    random: () => {
      wasUsed = true;
      return random();
    },
  });
  // The constructor draws one number for flutter. An unpatched klatt-syn ignores ours and silently uses Math.random.
  if (!wasUsed) throw new Error('klatt-syn is not patched, so renders would not be repeatable. Run: npx patch-package');
  return voice;
}
