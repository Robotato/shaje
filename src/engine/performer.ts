// Performs one line from start to finish. Live playback and exported files both use this, so they cannot drift apart.
import type { FrameCurves } from './curves.ts';
import { readNoise, readVoiceGate, type ConsonantNoise } from './consonant-noise.ts';
import { OUTPUT_DELAY_SAMPLES, OutputStage } from './output-stage.ts';
import { FRAME_SAMPLES, SAMPLE_RATE } from './timing.ts';
import { clamp, createVoice, decibelsToGain, frameParameters, type VoiceFrame, type VoiceSettings } from './voice.ts';

/** Everything needed to perform a line. Plain data, so it can be sent to the AudioWorklet. */
export interface Performance {
  /** Seeds the voice's noise and flutter. */
  nodeId: string;
  frames: VoiceFrame[];
  curves: FrameCurves;
  noise: ConsonantNoise;
}

/** Moving a slider during playback glides there, closing this share of the distance in each frame. */
const GLIDE_PER_FRAME = 0.35;
/** The end is faded, in case the user has cut the silence that would have let the voice ring out. */
const FINAL_FADE_SAMPLES = Math.round(0.005 * SAMPLE_RATE);

/** One pass through a line. Make a new Performer for every pass. */
export class Performer {
  private readonly synth;
  private readonly output = new OutputStage();
  private readonly voice: VoiceSettings;
  private readonly chunk = new Float64Array(FRAME_SAMPLES);
  private noiseSize = 0;
  private noiseGain = 1;
  /** Samples fed to the output stage so far. */
  private fed = 0;
  /** Samples handed out so far. */
  private played = 0;

  constructor(nodeId: string, voice: VoiceSettings) {
    this.synth = createVoice(nodeId);
    this.voice = { ...voice };
  }

  /** Seconds performed so far. */
  get position(): number {
    return this.played / SAMPLE_RATE;
  }

  /** Fills `out` from `offset`. Returns how many samples it wrote, which is fewer than asked at the end of the line. */
  perform(line: Performance, voice: VoiceSettings, out: Float32Array, offset = 0): number {
    const total = line.frames.length * FRAME_SAMPLES;
    // The limiter runs behind. Swallow its opening silence, so that times in the plan match times in the sound.
    while (this.fed < OUTPUT_DELAY_SAMPLES) this.nextSample(line, voice);
    let written = 0;
    while (offset + written < out.length && this.played < total) {
      const fade = Math.min(1, (total - this.played) / FINAL_FADE_SAMPLES);
      out[offset + written] = this.nextSample(line, voice) * fade;
      written++;
      this.played++;
    }
    return written;
  }

  private nextSample(line: Performance, target: VoiceSettings): number {
    const frame = Math.floor(this.fed / FRAME_SAMPLES);
    const withinFrame = this.fed % FRAME_SAMPLES;
    const seconds = this.fed / SAMPLE_RATE;
    this.fed++;
    if (frame >= line.frames.length) return this.output.process(0, 0);
    if (withinFrame === 0) this.startFrame(line, frame, target);
    const voiced = this.chunk[withinFrame] * readVoiceGate(line.noise, seconds);
    const noise = readNoise(line.noise, seconds, this.noiseSize) * this.noiseGain;
    return this.output.process(voiced, noise);
  }

  private startFrame(line: Performance, frame: number, target: VoiceSettings): void {
    const { voice } = this;
    for (const setting of ['size', 'weight', 'pitch', 'melody'] as const) {
      voice[setting] += (target[setting] - voice[setting]) * GLIDE_PER_FRAME;
    }
    const offsets = {
      pitch: line.curves.pitch[frame],
      loudness: line.curves.loudness[frame],
      weight: line.curves.weight[frame],
      size: line.curves.size[frame],
    };
    this.synth.generateFrame(frameParameters(line.frames[frame], voice, offsets), this.chunk);
    this.noiseSize = clamp(voice.size + offsets.size, 0, 1);
    this.noiseGain = decibelsToGain(offsets.loudness);
  }
}

/** Performs a whole line at once. */
export function renderLine(line: Performance, voice: VoiceSettings): Float32Array {
  const samples = new Float32Array(line.frames.length * FRAME_SAMPLES);
  new Performer(line.nodeId, voice).perform(line, voice, samples);
  return samples;
}
