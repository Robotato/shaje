// The Utterance: a line of dialogue as it passes through the effects. It holds the syllables and the curves, so an
// effect can change either. Utterances are never modified; every change makes a new one.
import { addCurves, type Curve, type CurveName, type SyllableCurves } from '../engine/curves.ts';
import type { SpokenSyllable } from '../engine/arpabet.ts';
import { arrangeSpeech, readAloud, type Ending, type Speech, type TimedSyllable } from '../engine/speech.ts';

/** Unique within its node, and never reused. Curves belong to a syllable through this, not to a time in the line. */
export type SyllableId = string;

export interface Syllable extends SpokenSyllable {
  readonly id: SyllableId;
  /** Stretches the syllable: 1 = as the engine reads it. */
  readonly length: number;
  /** Milliseconds, or null to follow the engine. */
  readonly silenceAfter: number | null;
  /** What the user chose, as opposed to the engine's reading. Editing the text keeps these and re-reads the rest. */
  readonly setByUser: readonly 'stress'[];
}

/** One displayed word, with everything spoken for it: "42" holds the syllables of "forty two". */
export interface Word {
  readonly text: string;
  readonly ending: Ending;
  readonly setByUser: readonly ('pronunciation' | 'ending')[];
  /** May be empty, for text that is shown but not spoken. */
  readonly syllables: readonly Syllable[];
}

export interface Utterance {
  readonly words: readonly Word[];
  /** 1 = the engine's normal speed. */
  readonly speed: number;
  /** Offsets by syllable. Every effect adds to these, and limits are applied only when the line is performed. */
  readonly curves: Readonly<Record<SyllableId, SyllableCurves>>;
}

export const syllablesOf = (words: readonly Word[]): Syllable[] => words.flatMap(word => word.syllables);

/** Returns the utterance with one more curve added to a syllable. */
export function addCurve(utterance: Utterance, id: SyllableId, name: CurveName, curve: Curve): Utterance {
  const existing = utterance.curves[id];
  const combined = { ...existing, [name]: addCurves(existing?.[name], curve) };
  return { ...utterance, curves: { ...utterance.curves, [id]: combined } };
}

/** Gives each phrase ending to the last syllable spoken before it, which may be in an earlier word. */
function withEndings(words: readonly Word[]): TimedSyllable[] {
  const timed: TimedSyllable[] = [];
  for (const word of words) {
    for (const { phones, stress, length, silenceAfter } of word.syllables) {
      timed.push({ phones, stress, length, silenceAfter, ending: 'none' });
    }
    if (word.ending !== 'none' && timed.length) timed[timed.length - 1].ending = word.ending;
  }
  return timed;
}

const speechCache = new WeakMap<readonly Word[], { speed: number; speech: Speech }>();

/**
 * Works out the real timing and pitch, or returns null if there is nothing to say. Effects that need durations ask
 * for this. Repeated calls are free until the words or speed change.
 */
export function speechOf({ words, speed }: Utterance): Speech | null {
  const cached = speechCache.get(words);
  if (cached?.speed === speed) return cached.speech;
  const syllables = withEndings(words);
  if (!syllables.length) return null;
  const speech = arrangeSpeech(readAloud(syllables, speed), syllables);
  speechCache.set(words, { speed, speech });
  return speech;
}

/** The curves in the order the syllables are spoken. Curves for syllables that are missing are left out. */
export const curvesInOrder = ({ words, curves }: Utterance): SyllableCurves[] => syllablesOf(words).map(({ id }) => curves[id] ?? {});
