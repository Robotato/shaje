// Measures how loud the synth is at each size and weight, and writes the correction that evens it out.
// Run this after changing openPhaseRatio, tiltDb or the formant scaling in src/voice.js.
import { readFile, writeFile } from 'node:fs/promises';
import { Generator, frameParams } from '../src/voice.js';

const SAMPLE_RATE = 44100, FRAME = SAMPLE_RATE / 100, STEPS = 5, TARGET_RMS = 0.12, PITCH = 165;
const data = new URL('../data/', import.meta.url);
const tracks = JSON.parse(await readFile(new URL('preset-tracks.json', data), 'utf8'));

function voicedRms(frames, settings) {
  const synth = new Generator({ sampleRate: SAMPLE_RATE, glottalSourceType: 1 }), chunk = new Float64Array(FRAME);
  let sum = 0, count = 0;
  for (const frame of frames) { synth.generateFrame(frameParams(frame, settings), chunk); for (const x of chunk) if (Math.abs(x) > 1e-6) { sum += x * x; count++; } }
  return Math.sqrt(sum / count);
}
const table = [];
for (let w = 0; w < STEPS; w++) table.push(Array.from({ length: STEPS }, (_, s) => {
  const levels = ['weary', 'early', 'away'].map(id => voicedRms(tracks[id].frames, { size: s / (STEPS - 1), weight: w / (STEPS - 1), pitch: PITCH }));
  return +(20 * Math.log10(TARGET_RMS / (levels.reduce((a, b) => a + b) / levels.length))).toFixed(1);
}));
await writeFile(new URL('loudness.json', data), JSON.stringify(table));
console.log('decibels, one row per weight (light to heavy), one column per size (small to large)'); console.table(table);
