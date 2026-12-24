// What the page and the AudioWorklet say to each other.
import type { FrameCurves } from '../engine/curves.ts';
import type { Performance } from '../engine/performer.ts';
import type { VoiceSettings } from '../engine/voice.ts';

export type WorkletCommand =
  | { type: 'line'; line: Performance }
  /** New curves for the line it already has. */
  | { type: 'curves'; curves: FrameCurves }
  | { type: 'voice'; voice: VoiceSettings }
  | { type: 'loop'; loop: boolean }
  /** Starts from the beginning. */
  | { type: 'play' }
  | { type: 'stop' };

export type WorkletReport = { type: 'position'; seconds: number } | { type: 'ended' };

export const WORKLET_NAME = 'shaje-voice';
