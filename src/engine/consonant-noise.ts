// Hisses and pops. Too intricate to perform live, so they are rendered ahead of time and mixed in.
import { NOISE_RATE } from './timing.ts';
import { tractScale } from './voice.ts';
import type { Consonant, Plan } from './text-engine.ts';

/** Vocal tract sizes at which noise is rendered. Sizes in between are blended live. */
export const NOISE_SIZES = [0, 0.5, 1];

export interface ConsonantNoise {
  /** One recording per entry in NOISE_SIZES, or none if the line has no noisy consonants. */
  bySize: Float32Array[];
  /** How much of the voice gets through at each sample. It closes just before a pop. */
  voiceGate: Float32Array;
}

/**
 * Renders the plan with and without consonants and keeps the difference, which leaves only the noise.
 * The slow step: about a quarter of a second per second of speech. Run it in a worker.
 */
export function renderConsonantNoise(plan: Plan, render: (plan: Plan, consonants: Consonant[]) => Float32Array): ConsonantNoise {
  if (!plan.consonants.length) {
    return { bySize: [], voiceGate: voiceGate(plan, Math.ceil(plan.duration * NOISE_RATE)) };
  }
  const voiceOnly = render(plan, []);
  const bySize = NOISE_SIZES.map(size => {
    const resized = plan.consonants.map(consonant => scaleConsonant(consonant, 1 / tractScale(size)));
    return render(plan, resized).map((sample, i) => sample - voiceOnly[i]);
  });
  return { bySize, voiceGate: voiceGate(plan, voiceOnly.length) };
}

const FREQUENCY_FIELDS = [
  'bpLow', 'bpHigh', 'zeroHz', 'peak1', 'peak2', 'peak3', 'peak1End', 'peak2End',
  'bw1', 'bw2', 'bw3', 'jetLow', 'jetHigh', 'earDipHz', 'softLpHz',
];
const HIGHEST_NOISE_HZ = NOISE_RATE * 0.47;

/** A smaller mouth makes every consonant brighter. */
function scaleConsonant(consonant: Consonant, scale: number): Consonant {
  const scaled: Record<string, unknown> = { ...consonant };
  for (const field of FREQUENCY_FIELDS) {
    const value = scaled[field];
    if (typeof value === 'number') scaled[field] = Math.min(value * scale, HIGHEST_NOISE_HZ);
  }
  return scaled as unknown as Consonant;
}

function voiceGate(plan: Plan, length: number): Float32Array {
  const gate = new Float32Array(length).fill(1);
  for (const closure of plan.stopClosures) {
    const first = Math.floor(closure.start * NOISE_RATE);
    const last = Math.min(length - 1, Math.ceil(closure.end * NOISE_RATE));
    const fadeIn = ((closure.fadeInMs || 6.5) * NOISE_RATE) / 1000;
    const fadeOut = ((closure.fadeOutMs || 4.2) * NOISE_RATE) / 1000;
    for (let i = Math.max(0, first); i <= last; i++) {
      const depth = Math.min(1, (i - first) / fadeIn, (last - i) / fadeOut);
      gate[i] = Math.min(gate[i], Math.pow(10, ((closure.attenDb ?? -48) * depth) / 20));
    }
  }
  return gate;
}

/** The noise at a moment, blending the two nearest recorded sizes. */
export function readNoise({ bySize }: ConsonantNoise, seconds: number, size: number): number {
  if (!bySize.length) return 0;
  const position = seconds * NOISE_RATE;
  const index = Math.floor(position);
  const fraction = position - index;
  const place = size * (NOISE_SIZES.length - 1);
  const smaller = Math.min(NOISE_SIZES.length - 2, Math.floor(place));
  const mix = place - smaller;
  const sampleOf = (recording: Float32Array) =>
    index + 1 < recording.length ? recording[index] * (1 - fraction) + recording[index + 1] * fraction : 0;
  return (
    sampleOf(bySize[smaller]) * Math.cos((mix * Math.PI) / 2) ** 2 + sampleOf(bySize[smaller + 1]) * Math.sin((mix * Math.PI) / 2) ** 2
  );
}

export function readVoiceGate({ voiceGate }: ConsonantNoise, seconds: number): number {
  const index = Math.floor(seconds * NOISE_RATE);
  return index < voiceGate.length ? voiceGate[index] : 1;
}
