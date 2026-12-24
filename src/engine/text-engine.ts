// The only file that talks to klatt-lf-synth, which turns text or ARPAbet into a "plan": a timeline of pitch,
// voicing and mouth shapes, plus consonants and the silences before pops.
import {
  compileMultilingualUtterance,
  init,
  initSync,
  isInitialized,
  synthesizeFromPlan,
  type ConsonantDescriptor,
  type SynthesisPlan,
} from 'klatt-lf-synth/wasm';
import { parsePronunciation, isVowel, type SpokenSyllable, type Stress } from './arpabet.ts';
import { NOISE_RATE } from './timing.ts';

export type Plan = SynthesisPlan;
export type Consonant = ConsonantDescriptor;

/** Loads the engine. Nothing else in this file works before it finishes. */
export async function loadTextEngine(wasmUrl: string): Promise<void> {
  if (!isInitialized()) await init({ module_or_path: wasmUrl });
}
/** The same, from a file already in memory. Used by tests. */
export function loadTextEngineFromBytes(bytes: BufferSource): void {
  if (!isInitialized()) initSync({ module: bytes });
}

/** Seeds the consonant noise. Changing it changes how every saved line sounds. */
const CONSONANT_SEED = 1;

const compile = (input: string, speed: number) =>
  compileMultilingualUtterance(input, { voice: 'female', seed: CONSONANT_SEED, lang: 'en', speed });

function spokenSyllables(input: string, speed = 1) {
  const result = compile(input, speed);
  return { plan: result.plan, syllables: result.groundTruth.syllables.filter(s => s.phonetic) };
}

/** Reads English text. Returns spoken words, each a list of syllables, or none if nothing can be spoken. */
export function readEnglish(text: string): SpokenSyllable[][] {
  let syllables;
  try {
    syllables = spokenSyllables(text).syllables;
  } catch {
    return []; // the engine throws when it finds no English at all
  }
  const words: SpokenSyllable[][] = [];
  for (const syllable of syllables) {
    if (syllable.wordInitial || !words.length) words.push([]);
    words[words.length - 1].push(splitStress(syllable.arpabet ?? ''));
  }
  return words;
}

/** Divides a typed pronunciation into syllables, or throws a PronunciationError. */
export function readPronunciation(typed: string): SpokenSyllable[] {
  const phones = parsePronunciation(typed);
  const hasOneVowel = phones.filter(phone => isVowel(phone.replace(/\d/, ''))).length === 1;
  // Vowels typed without a stress number get one: strong if the word has a single vowel, otherwise weak.
  const complete = phones.map(phone => (isVowel(phone) ? phone + (hasOneVowel ? '1' : '0') : phone));
  return spokenSyllables(complete.join(' ')).syllables.map(s => splitStress(s.arpabet ?? ''));
}

const splitStress = (arpabet: string): SpokenSyllable => ({
  phones: arpabet.replace(/\d/g, ''),
  stress: Number(arpabet.match(/\d/)?.[0] ?? 0) as Stress,
});

/** When something happens, in seconds. */
export interface TimeSpan {
  start: number;
  end: number;
}

/** Compiles ARPAbet with punctuation. Returns the plan and when each syllable is spoken. */
export function compileArpabet(arpabet: string, speed: number, expectedSyllables: number): { plan: Plan; times: TimeSpan[] } {
  const { plan, syllables } = spokenSyllables(arpabet, speed);
  // ARPAbet input loses word boundaries, so syllables can only be matched by counting them.
  if (syllables.length !== expectedSyllables) {
    throw new Error(`The engine returned ${syllables.length} syllables instead of ${expectedSyllables}: ${arpabet}`);
  }
  return { plan, times: syllables.map(s => ({ start: s.xmin, end: s.xmax })) };
}

/** Renders a plan with the given consonants. Slow: about 0.1 seconds per second of speech. */
export const renderPlan = (plan: Plan, consonants: Consonant[]): Float32Array =>
  synthesizeFromPlan({ ...plan, consonants }, { sampleRate: NOISE_RATE }).pcm;
