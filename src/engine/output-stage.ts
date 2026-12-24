// The last stage: a low-pass filter on the voice, then a limiter on everything.
//
// The prototype used the browser's own BiquadFilterNode and DynamicsCompressorNode. These do the same job in our own
// code, so the sound cannot change with the browser. The filter follows the Web Audio specification exactly. The
// limiter uses its published compression curve, with a simpler attack and release tuned to match by measurement.
import { SAMPLE_RATE } from './timing.ts';
import { decibelsToGain } from './voice.ts';

/** Rolling the voice off gives the narrow sound of early speech hardware. Consonants stay bright, or S turns to mush. */
const VOICE_CUTOFF_HZ = 5000;
const VOICE_RESONANCE_DB = 1;

class LowPassFilter {
  private readonly b0: number;
  private readonly b1: number;
  private readonly a1: number;
  private readonly a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(cutoffHz: number, resonanceDb: number) {
    const angle = (2 * Math.PI * cutoffHz) / SAMPLE_RATE;
    const alpha = Math.sin(angle) / (2 * decibelsToGain(resonanceDb));
    const scale = 1 + alpha;
    this.b1 = (1 - Math.cos(angle)) / scale;
    this.b0 = this.b1 / 2;
    this.a1 = (-2 * Math.cos(angle)) / scale;
    this.a2 = (1 - alpha) / scale;
  }

  process(x: number): number {
    const y = this.b0 * (x + this.x2) + this.b1 * this.x1 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

const THRESHOLD = decibelsToGain(-8);
const KNEE_END = decibelsToGain(-8 + 30);
const RATIO = 12;
const ATTACK_SECONDS = 0.003;
const RELEASE_SECONDS = 0.25;
/** The limiter sees this far ahead, so it can turn down before a peak instead of after it. */
const LOOKAHEAD_SAMPLES = Math.round(0.006 * SAMPLE_RATE);

/** Above the threshold, output rises ever more slowly. */
const kneeLevel = (level: number, sharpness: number) => THRESHOLD + (1 - Math.exp(-sharpness * (level - THRESHOLD))) / sharpness;

/** How sharply the knee bends, chosen so that it meets the full ratio where the knee ends. */
const KNEE_SHARPNESS = findKneeSharpness();

function findKneeSharpness(): number {
  // In decibels, the knee's slope at its end is (d out / d in) * (in / out).
  const slopeAtEnd = (sharpness: number) =>
    (Math.exp(-sharpness * (KNEE_END - THRESHOLD)) * KNEE_END) / kneeLevel(KNEE_END, sharpness);
  let low = 0.1;
  let high = 10000;
  for (let i = 0; i < 60; i++) {
    const middle = Math.sqrt(low * high);
    if (slopeAtEnd(middle) > 1 / RATIO) low = middle;
    else high = middle;
  }
  return low;
}

/** Output level for a given input level. */
function compress(level: number): number {
  if (level <= THRESHOLD) return level;
  if (level <= KNEE_END) return kneeLevel(level, KNEE_SHARPNESS);
  return kneeLevel(KNEE_END, KNEE_SHARPNESS) * Math.pow(level / KNEE_END, 1 / RATIO);
}

/** Restores part of the volume that compression takes away. */
const MAKEUP_GAIN = Math.pow(1 / compress(1), 0.6);

class Limiter {
  private readonly delayed = new Float64Array(LOOKAHEAD_SAMPLES);
  private position = 0;
  private gain = 1;

  process(x: number): number {
    const level = Math.abs(x);
    const wanted = level > THRESHOLD ? compress(level) / level : 1;
    const seconds = wanted < this.gain ? ATTACK_SECONDS : RELEASE_SECONDS;
    this.gain += (wanted - this.gain) * (1 - Math.exp(-1 / (seconds * SAMPLE_RATE)));

    const y = this.delayed[this.position];
    this.delayed[this.position] = x;
    this.position = (this.position + 1) % LOOKAHEAD_SAMPLES;
    return y * this.gain * MAKEUP_GAIN;
  }
}

/** Samples by which the output runs behind the input. */
export const OUTPUT_DELAY_SAMPLES = LOOKAHEAD_SAMPLES;

export class OutputStage {
  private readonly filter = new LowPassFilter(VOICE_CUTOFF_HZ, VOICE_RESONANCE_DB);
  private readonly limiter = new Limiter();

  process(voice: number, noise: number): number {
    return this.limiter.process(this.filter.process(voice) + noise);
  }
}
