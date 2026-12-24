// Performs lines on the audio thread, so nothing the page does can interrupt the sound.
import { Performer, type Performance } from '../engine/performer.ts';
import { SAMPLE_RATE } from '../engine/timing.ts';
import type { VoiceSettings } from '../engine/voice.ts';
import { WORKLET_NAME, type WorkletCommand, type WorkletReport } from './worklet-messages.ts';

const REST_BETWEEN_LOOPS = Math.round(0.35 * SAMPLE_RATE);
/** Stopping fades out over this long, so it does not click. */
const STOP_FADE_SAMPLES = Math.round(0.008 * SAMPLE_RATE);
const SAMPLES_BETWEEN_REPORTS = 1024;

class VoiceProcessor extends AudioWorkletProcessor {
  private line: Performance | null = null;
  private voice: VoiceSettings | null = null;
  private loop = false;
  private performer: Performer | null = null;
  private rest = 0;
  private sinceReport = 0;
  /** While stopping, samples left in the fade. Null when not stopping. */
  private fadeLeft: number | null = null;
  /** What to do once the fade is over. */
  private restartAfterFade = false;
  private nextLine: Performance | null = null;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<WorkletCommand>) => this.obey(data);
  }

  private obey(command: WorkletCommand): void {
    switch (command.type) {
      case 'line':
        if (this.performer) this.nextLine = command.line; // the old line is still fading out
        else this.line = command.line;
        break;
      case 'curves': {
        const target = this.nextLine ?? this.line;
        if (target) target.curves = command.curves;
        break;
      }
      case 'voice':
        this.voice = command.voice;
        break;
      case 'loop':
        this.loop = command.loop;
        break;
      case 'play':
        if (this.performer) this.fadeOut(true);
        else this.start();
        break;
      case 'stop':
        this.rest = 0;
        if (this.performer) this.fadeOut(false);
        break;
    }
  }

  private start(): void {
    if (this.nextLine) this.line = this.nextLine;
    this.nextLine = null;
    this.rest = 0;
    this.fadeLeft = null;
    this.performer = this.line && this.voice ? new Performer(this.line.nodeId, this.voice) : null;
  }

  private fadeOut(restart: boolean): void {
    this.fadeLeft ??= STOP_FADE_SAMPLES;
    this.restartAfterFade = restart;
  }

  private report(report: WorkletReport): void {
    this.port.postMessage(report);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0][0];
    if (this.rest > 0) {
      this.rest -= out.length;
      if (this.rest <= 0) this.start();
      return true;
    }
    if (!this.performer || !this.line || !this.voice) return true;

    const written = this.performer.perform(this.line, this.voice, out);
    if (this.fadeLeft !== null) {
      for (let i = 0; i < out.length; i++) out[i] *= Math.max(0, this.fadeLeft - i) / STOP_FADE_SAMPLES;
      this.fadeLeft -= out.length;
      if (this.fadeLeft > 0) return true;
      this.performer = null;
      if (this.restartAfterFade) this.start();
      else if (this.nextLine) [this.line, this.nextLine] = [this.nextLine, null];
      return true;
    }
    this.sinceReport += out.length;
    if (this.sinceReport >= SAMPLES_BETWEEN_REPORTS) {
      this.sinceReport = 0;
      this.report({ type: 'position', seconds: this.performer.position });
    }
    if (written < out.length) {
      this.performer = null;
      if (this.loop) this.rest = REST_BETWEEN_LOOPS;
      else this.report({ type: 'ended' });
    }
    return true;
  }
}

registerProcessor(WORKLET_NAME, VoiceProcessor);
