import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as Line from '../src/line.js';

const SPEED = 0.85, RATE = 44100, FRAME = RATE / 100;
const flat = words => words.flatMap(w => w.syllables);
const pauses = text => Line.wordsFromText(text).map(w => w.text + w.pause).join(' ');

// Render the way the page does, at fixed settings, and return samples plus syllable times.
async function perform(words, nodeId = 'n0001') {
  const sylls = flat(words), { plan, times } = Line.stretchLine(Line.composeLine(words, SPEED), sylls), frames = Line.framesOf(plan);
  const curves = Line.handleCurves(times, sylls, frames.length), sound = await Line.renderNoise(plan), synth = Line.createVoice(nodeId, RATE);
  const samples = new Float32Array(frames.length * FRAME), chunk = new Float64Array(FRAME);
  frames.forEach((frame, f) => {
    synth.generateFrame(Line.frameParams(frame, { size: 0.35, weight: 0.5 + curves.weight[f], pitch: 190 * 2 ** (curves.pitch[f] / 12) }, curves.loudness[f]), chunk);
    for (let i = 0; i < FRAME; i++) { const t = (f * FRAME + i) / RATE; samples[f * FRAME + i] = chunk[i] * Line.readGate(sound, t) + Line.readNoise(sound, t, 0.35) * 10 ** (curves.loudness[f] / 20); }
  });
  return { samples, times };
}
const levelDb = ({ samples, times }, i) => { const part = samples.slice(times[i].start * RATE | 0, times[i].end * RATE | 0); return 10 * Math.log10(part.reduce((s, x) => s + x * x, 0) / part.length); };

test('punctuation becomes pauses', () => {
  assert.equal(pauses('Well, hello there... are you ready?'), 'Well, hello there. are you ready?');
  assert.equal(pauses('I never said she stole my money.'), 'I never said she stole my money.');
});
test('changing any stress keeps the syllable count', () => {
  for (const text of ['I never said she stole my money.', 'The strengths of twelfths, sixths and texts.']) {
    const words = Line.wordsFromText(text), count = flat(words).length;
    for (const s of flat(words)) for (const level of [0, 1, 2]) { const old = s.stress; s.stress = level; assert.equal(Line.composeLine(words, SPEED).times.length, count); s.stress = old; }
  }
});
test('pronunciations are validated before the engine sees them', () => {
  assert.equal(Line.syllablesFromPronunciation('p l ax0 r ow1 m ax0').map(Line.syllableText).join(' · '), 'P L AX0 · R OW1 · M AX0');
  assert.throws(() => Line.syllablesFromPronunciation('B QQ1'), e => e.badPhone === 'QQ1');
  assert.throws(() => Line.syllablesFromPronunciation('S T'), e => e.noVowel);
});
test('length stretches one syllable and shifts the rest', () => {
  const words = Line.wordsFromText('Please go back to the big red house.'), sylls = flat(words), base = Line.composeLine(words, SPEED), before = Line.stretchLine(base, sylls).times;
  sylls[5].length = 1.8; const after = Line.stretchLine(base, sylls).times, added = (before[5].end - before[5].start) * 0.8;
  assert.ok(Math.abs(after[5].end - before[5].end - added) < 1e-9); assert.ok(Math.abs(after[6].start - before[6].start - added) < 1e-9); assert.equal(after[4].start, before[4].start);
});
test('6 dB of loudness measures as 6 dB', async () => {
  const words = Line.wordsFromText('Please go back to the big red house.'), plain = await perform(words); flat(words)[5].loudness = 6;
  assert.ok(Math.abs(levelDb(await perform(words), 5) - levelDb(plain, 5) - 6) < 0.5);
});
test('a node renders the same samples every time, and other nodes differ', async () => {
  const text = 'Park the car in the yard.', render = async nodeId => (await perform(Line.wordsFromText(text), nodeId)).samples;
  const first = await render('n0001'), second = await render('n0001'), otherNode = await render('n0002');
  assert.ok(first.some(sample => sample !== 0), 'the render is silent');
  assert.equal(second.length, first.length);
  assert.equal(first.findIndex((sample, i) => sample !== second[i]), -1, 'index of the first sample that differs');
  assert.ok(first.some((sample, i) => sample !== otherNode[i]), 'the node ID has no effect');
});
test('WAV header describes its contents', () => {
  const wav = Line.encodeWav(new Float32Array(100), RATE), view = new DataView(wav.buffer);
  assert.equal(wav.length, 244); assert.equal(view.getUint32(24, true), RATE); assert.equal(view.getUint32(40, true), 200);
});
test('loudness table is 5 by 5', async () => { const t = JSON.parse(await readFile(new URL('../data/loudness.json', import.meta.url))); assert.ok(t.length === 5 && t.every(r => r.length === 5)); });
