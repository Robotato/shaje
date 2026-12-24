import { describe, expect, test } from 'vitest';
// The prototype's engine, to prove that moving the code did not change the sound.
// @ts-expect-error -- plain JavaScript without types
import * as Prototype from '../../line-reading/src/line.js';
import { PronunciationError, syllableText } from '../../src/engine/arpabet.ts';
import { readNoise, readVoiceGate } from '../../src/engine/consonant-noise.ts';
import { renderLine } from '../../src/engine/performer.ts';
import { readEnglish, readPronunciation } from '../../src/engine/text-engine.ts';
import { FRAME_SAMPLES, SAMPLE_RATE } from '../../src/engine/timing.ts';
import { createVoice, frameParameters, loudnessCorrectionDb } from '../../src/engine/voice.ts';
import { encodeWav } from '../../src/engine/wav.ts';
import { firstDifference, levelDb, performanceOf, speak, TEST_SPEED, TEST_VOICE, timedSyllables } from './helpers.ts';

const NO_OFFSETS = { pitch: 0, loudness: 0, weight: 0, size: 0 };

test.each([
  ['as read', 1],
  ['with one syllable stretched', 1.8],
])('matches the prototype sample for sample, %s', async (_, length) => {
  const text = 'Please go back to the big red house.';
  const voice = { ...TEST_VOICE, melody: 1.4 };

  const words = Prototype.wordsFromText(text);
  const oldSyllables = words.flatMap((word: { syllables: object[] }) => word.syllables);
  oldSyllables[5].length = length;
  const oldLine = Prototype.stretchLine(Prototype.composeLine(words, TEST_SPEED), oldSyllables);
  const oldFrames: number[][] = Prototype.framesOf(oldLine.plan);
  const oldNoise = await Prototype.renderNoise(oldLine.plan);
  const oldVoice = createVoice('n0001');

  const syllables = timedSyllables(text);
  syllables[5].length = length;
  const speech = speak(syllables);
  const { noise } = performanceOf(speech);
  const newVoice = createVoice('n0001');

  expect(speech.frames.length).toBe(oldFrames.length);
  const oldSamples: number[] = [];
  const newSamples: number[] = [];
  const oldChunk = new Float64Array(FRAME_SAMPLES);
  const newChunk = new Float64Array(FRAME_SAMPLES);
  oldFrames.forEach((oldFrame, f) => {
    const frame = [1000 * Math.pow(oldFrame[0] / 1000, voice.melody), ...oldFrame.slice(1)];
    oldVoice.generateFrame(Prototype.frameParams(frame, voice, loudnessCorrectionDb(voice.size, voice.weight)), oldChunk);
    newVoice.generateFrame(frameParameters(speech.frames[f], voice, NO_OFFSETS), newChunk);
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const seconds = (f * FRAME_SAMPLES + i) / SAMPLE_RATE;
      oldSamples.push(oldChunk[i] * Prototype.readGate(oldNoise, seconds) + Prototype.readNoise(oldNoise, seconds, voice.size));
      newSamples.push(newChunk[i] * readVoiceGate(noise, seconds) + readNoise(noise, seconds, voice.size));
    }
  });
  // Compared to within rounding, because pitch and gain are multiplied in a different order.
  const largestError = newSamples.reduce((largest, sample, i) => Math.max(largest, Math.abs(sample - oldSamples[i])), 0);
  expect(largestError).toBeLessThan(1e-9);
});

test('a node renders the same samples every time, and other nodes differ', () => {
  const speech = speak(timedSyllables('Park the car in the yard.'));
  const first = renderLine(performanceOf(speech), TEST_VOICE);
  const second = renderLine(performanceOf(speech), TEST_VOICE);
  const otherNode = renderLine(performanceOf(speech, undefined, 'n0002'), TEST_VOICE);
  expect(first.some(sample => sample !== 0)).toBe(true);
  expect(firstDifference(first, second)).toBe(-1);
  expect(firstDifference(first, otherNode)).not.toBe(-1);
});

test('stress can change without changing the number of syllables', () => {
  for (const text of ['I never said she stole my money.', 'The strengths of twelfths, sixths and texts.']) {
    const syllables = timedSyllables(text);
    for (const syllable of syllables) {
      const original = syllable.stress;
      for (const stress of [0, 1, 2] as const) {
        syllable.stress = stress;
        expect(speak(syllables).times).toHaveLength(syllables.length);
      }
      syllable.stress = original;
    }
  }
});

test('pronunciations are checked before the engine sees them', () => {
  expect(readPronunciation('p l ax0 r ow1 m ax0').map(syllableText)).toEqual(['P L AX0', 'R OW1', 'M AX0']);
  expect(() => readPronunciation('B QQ1')).toThrow(PronunciationError);
  expect(() => readPronunciation('B QQ1')).toThrow('QQ1');
  expect(() => readPronunciation('S T')).toThrow('vowel');
});

test('text with no English in it gives no words', () => {
  expect(readEnglish('你好')).toEqual([]);
  expect(readEnglish('...')).toEqual([]);
});

describe('silences', () => {
  const words = () => timedSyllables('I never said she stole my money');

  test('one inserted inside a word shifts what follows and is silent', () => {
    const syllables = words();
    const before = speak(syllables);
    syllables[1].silenceAfter = 300; // inside "never"
    const after = speak(syllables);
    expect(after.times[2].start - after.times[1].end).toBeCloseTo(0.3, 9);
    expect(after.times[6].end - before.times[6].end).toBeCloseTo(0.3, 9);
    const samples = renderLine(performanceOf(after), TEST_VOICE);
    const { end } = after.times[1];
    expect(levelDb(samples, end + 0.05, end + 0.25)).toBeLessThan(levelDb(samples, end - 0.1, end - 0.03) - 50);
  });

  test('one inserted inside a word does not click', () => {
    const syllables = words();
    const highest = (samples: Float32Array, from: number, to: number) => {
      // A click is a sudden step, which shows as a large second difference.
      let largest = 0;
      for (let i = Math.round(from * SAMPLE_RATE); i < to * SAMPLE_RATE; i++) {
        largest = Math.max(largest, Math.abs(samples[i] - 2 * samples[i - 1] + samples[i - 2]));
      }
      return largest;
    };
    const normal = renderLine(performanceOf(speak(syllables)), TEST_VOICE);
    const { times } = speak(syllables);
    const ordinary = highest(normal, times[1].start, times[2].end);
    syllables[1].silenceAfter = 300;
    const cut = speak(syllables);
    const samples = renderLine(performanceOf(cut), TEST_VOICE);
    expect(highest(samples, cut.times[1].end - 0.03, cut.times[2].start + 0.03)).toBeLessThanOrEqual(ordinary);
  });

  test('a rising ending keeps its rise when its silence is cut short', () => {
    const syllables = timedSyllables('are you ready go home');
    syllables[3].ending = 'rising';
    const pitchBefore = (speech: ReturnType<typeof speak>) => speech.frames[Math.floor(speech.times[3].end * 100) - 1].pitch;
    const full = speak(syllables);
    syllables[3].silenceAfter = 30;
    const cut = speak(syllables);
    expect(full.times[4].start - full.times[3].end).toBeGreaterThan(0.3);
    expect(cut.times[4].start - cut.times[3].end).toBeCloseTo(0.03, 9);
    expect(pitchBefore(cut)).toBe(pitchBefore(full));
  });

  test('an untouched silence follows speed and a resized one does not', () => {
    const syllables = timedSyllables('are you ready go home');
    syllables[3].ending = 'falling';
    const gapAt = (speed: number) => {
      const { times } = speak(syllables, speed);
      return times[4].start - times[3].end;
    };
    expect(gapAt(1.6)).toBeLessThan(gapAt(0.5) / 2);
    syllables[3].silenceAfter = 250;
    expect(gapAt(1.6)).toBeCloseTo(0.25, 9);
    expect(gapAt(0.5)).toBeCloseTo(0.25, 9);
  });

  test('one after the last syllable sets how long the line runs on', () => {
    const syllables = words();
    syllables[syllables.length - 1].silenceAfter = 900;
    const speech = speak(syllables);
    expect(speech.duration - speech.times.at(-1)!.end).toBeCloseTo(0.9, 9);
  });
});

test('a WAV header describes its contents', () => {
  const wav = encodeWav(new Float32Array(100));
  const view = new DataView(wav.buffer);
  expect(wav).toHaveLength(244);
  expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
  expect(view.getUint32(40, true)).toBe(200);
});
