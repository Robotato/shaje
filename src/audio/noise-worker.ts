// Renders consonant noise away from the page, which would otherwise freeze while it works.
import { renderConsonantNoise, type ConsonantNoise } from '../engine/consonant-noise.ts';
import { loadTextEngine, renderPlan, type Plan } from '../engine/text-engine.ts';
import wasmUrl from 'klatt-lf-synth/klatt_lf_synth.wasm?url';

export type NoiseRequest = Plan;
export type NoiseReply = { noise: ConsonantNoise } | { error: string };

const engineReady = loadTextEngine(wasmUrl);

self.onmessage = async ({ data: plan }: MessageEvent<NoiseRequest>) => {
  try {
    await engineReady;
    const noise = renderConsonantNoise(plan, renderPlan);
    const reply: NoiseReply = { noise };
    self.postMessage(reply, { transfer: [noise.voiceGate.buffer, ...noise.bySize.map(recording => recording.buffer)] });
  } catch (error) {
    const reply: NoiseReply = { error: String(error) };
    self.postMessage(reply);
  }
};
