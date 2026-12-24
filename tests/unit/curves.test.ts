import { describe, expect, test } from 'vitest';
import { addCurves, curvesToFrames, readCurve, type Curve } from '../../src/engine/curves.ts';
import { renderLine } from '../../src/engine/performer.ts';
import { levelDb, performanceOf, speak, TEST_VOICE, timedSyllables } from './helpers.ts';

const PEAK: Curve = [[0, 0], [0.4, 3], [1, -1]];

test('a curve is straight between its points and level outside them', () => {
  expect(readCurve(PEAK, 0.2)).toBeCloseTo(1.5);
  expect(readCurve([[0.5, 2]], 0)).toBe(2);
  expect(readCurve([[0.5, 2]], 1)).toBe(2);
  expect(readCurve(undefined, 0.5)).toBe(0);
});

test('adding curves is exact at every position', () => {
  const other: Curve = [[0.1, 1], [0.7, -2]];
  const sum = addCurves(PEAK, other);
  for (let position = 0; position <= 1; position += 0.05) {
    expect(readCurve(sum, position)).toBeCloseTo(readCurve(PEAK, position) + readCurve(other, position), 9);
  }
});

describe('across a line', () => {
  const times = [{ start: 0, end: 0.3 }, { start: 0.3, end: 0.6 }];

  test('a drawn shape is heard within one 10 ms step', () => {
    const { pitch } = curvesToFrames([{ pitch: PEAK }, {}], times, 60);
    const peak = pitch.indexOf(Math.max(...pitch));
    expect(Math.abs(peak * 0.01 - 0.4 * 0.3)).toBeLessThanOrEqual(0.01);
  });

  test('neighbours blend only near where they meet', () => {
    const { pitch } = curvesToFrames([{ pitch: [[0, 4]] }, {}], times, 60);
    expect(pitch[27]).toBe(4);
    expect(pitch[33]).toBe(0);
    const steps = Array.from(pitch).slice(1).map((value, i) => Math.abs(value - pitch[i]));
    expect(Math.max(...steps)).toBeLessThanOrEqual(1.001);
  });
});

test('6 dB of loudness measures as nearly 6 dB, before the limiter pushes back', () => {
  const speech = speak(timedSyllables('Please go back to the big red house.'));
  const quiet = speech.times.map(() => ({ loudness: [[0, -12]] as Curve }));
  const louder = quiet.map((curves, i) => (i === 5 ? { loudness: [[0, -6]] as Curve } : curves));
  const { start, end } = speech.times[5];
  const difference =
    levelDb(renderLine(performanceOf(speech, louder), TEST_VOICE), start, end) -
    levelDb(renderLine(performanceOf(speech, quiet), TEST_VOICE), start, end);
  expect(Math.abs(difference - 6)).toBeLessThan(0.5);
});

test('each kind of curve changes the sound', () => {
  const speech = speak(timedSyllables('A big house.'));
  const plain = renderLine(performanceOf(speech), TEST_VOICE);
  for (const name of ['pitch', 'loudness', 'weight', 'size'] as const) {
    const changed = renderLine(performanceOf(speech, speech.times.map(() => ({ [name]: [[0, 0.3]] as Curve }))), TEST_VOICE);
    expect(changed.some((sample, i) => Math.abs(sample - plain[i]) > 1e-3), name).toBe(true);
  }
});
