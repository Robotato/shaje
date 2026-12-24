import { describe, expect, test } from 'vitest';
import { curvesToFrames, readCurve } from '../../src/engine/curves.ts';
import { applyStroke, CURVE_RANGES, extendStroke, shiftCurve, type PenPosition, type Stroke } from '../../src/project/edit-curves.ts';
import { ProjectStore } from '../../src/project/project-store.ts';
import { changeNode, createNode, createProject, utteranceOf, type LineNode } from '../../src/project/project.ts';
import { curvesInOrder, speechOf, syllablesOf } from '../../src/project/utterance.ts';
import { chooseView, syllableAt, viewOf, xOf, zoomAround } from '../../src/ui/curve-view.ts';

const node = createNode('We were all away, you know.');
const speech = speechOf(utteranceOf(node))!;
const ids = syllablesOf(node.source.words).map(syllable => syllable.id);

const strokeThrough = (points: PenPosition[]): Stroke =>
  points.slice(1).reduce((stroke, point, i) => extendStroke(stroke, points[i], point), new Map() as Stroke);
const draw = (edits: LineNode['edits'], points: PenPosition[]) => applyStroke(edits, 'pitch', strokeThrough(points), ids, speech.times);
/** What the voice will be given, for each frame. */
const heard = (edits: LineNode['edits']) => curvesToFrames(curvesInOrder(utteranceOf({ ...node, edits })), speech.times, speech.frames.length).pitch;

describe('drawing', () => {
  /** A wavy line with a corner, sampled unevenly as a mouse would. */
  const shape = (seconds: number) => 5 * Math.sin(seconds * 9) + (seconds > 0.5 ? 2 : 0) * (seconds - 0.5);
  const from = speech.times[0].start;
  const to = speech.times[3].end;
  const path = Array.from({ length: 60 }, (_, i) => from + (to - from) * (i / 59) ** 1.3).map(seconds => ({ seconds, offset: shape(seconds) }));

  test('is heard as drawn, to within one 10 ms step', () => {
    const frames = heard(draw({}, path));
    for (let frame = Math.ceil(from * 100); frame <= Math.floor(to * 100); frame++) {
      const nearby = [-1, 0, 1].map(step => shape(frame / 100 + step / 100));
      expect(frames[frame]).toBeGreaterThan(Math.min(...nearby) - 0.05);
      expect(frames[frame]).toBeLessThan(Math.max(...nearby) + 0.05);
    }
  });

  test('gives the same line in either direction, to within half a step', () => {
    const HALF_A_STEP = 45 * 0.005; // the shape's steepest slope, per second, for 5 ms
    const forward = heard(draw({}, path));
    const backward = heard(draw({}, [...path].reverse()));
    // Not the last few steps, where the end of the stroke blends into what follows.
    for (let frame = 0; frame < to * 100 - 3; frame++) expect(Math.abs(forward[frame] - backward[frame])).toBeLessThan(HALF_A_STEP);
  });

  test('changes nothing further than one step from the stroke', () => {
    const { start, end } = speech.times[3];
    const before = { [ids[3]]: { pitch: [[0, -3], [0.2, 4], [0.9, 1]] as const }, [ids[4]]: { pitch: [[0, 1]] as const } };
    const middle = [0.4, 0.6].map(position => start + position * (end - start));
    const after = draw(before, [{ seconds: middle[0], offset: 6 }, { seconds: middle[1], offset: 6 }]);
    expect(after[ids[4]]).toBe(before[ids[4]]);
    const step = 0.0101 / (end - start);
    for (let position = 0; position <= 1; position += 0.01) {
      const offset = readCurve(after[ids[3]].pitch, position);
      if (position < 0.4 - 2 * step || position > 0.6 + 2 * step) expect(offset).toBeCloseTo(readCurve(before[ids[3]].pitch, position), 1);
      if (position > 0.4 + step && position < 0.6 - step) expect(offset).toBeCloseTo(6, 5);
    }
  });

  test('stays in range and in order, however wild the pen', () => {
    let wild = path[0];
    let stroke: Stroke = new Map();
    for (let i = 0; i < 300; i++) {
      const next = { seconds: ((i * 7919) % 1000) / 1000 * (speech.duration + 0.4) - 0.2, offset: ((i * 104729) % 100) - 50 };
      stroke = extendStroke(stroke, wild, next);
      wild = next;
    }
    const edits = applyStroke({}, 'loudness', stroke, ids, speech.times);
    expect(Object.keys(edits)).toEqual(ids);
    for (const { loudness } of Object.values(edits)) {
      loudness!.forEach(([position, offset], i) => {
        expect(position).toBeGreaterThanOrEqual(i ? loudness![i - 1][0] + 1e-6 : 0);
        expect(position).toBeLessThanOrEqual(1);
        expect(offset).toBeGreaterThanOrEqual(CURVE_RANGES.loudness[0]);
        expect(offset).toBeLessThanOrEqual(CURVE_RANGES.loudness[1]);
      });
    }
  });

  test('drawing along zero removes the curve', () => {
    const { start, end } = speech.times[1];
    const before = { [ids[1]]: { pitch: [[0, 4]] as const } };
    expect(draw(before, [{ seconds: start - 0.01, offset: 0 }, { seconds: end + 0.01, offset: 0 }])).toEqual({});
  });
});

describe('shifting', () => {
  const drawn = { s1: { pitch: [[0, -2], [0.5, 6], [1, 0]] as const, size: [[0, 0.1]] as const } };
  test('moves every point equally', () => {
    expect(shiftCurve(drawn, 's1', 'pitch', 1.5).s1.pitch).toEqual([[0, -0.5], [0.5, 7.5], [1, 1.5]]);
  });
  test('stops at the edge of the range without changing shape', () => {
    expect(shiftCurve(drawn, 's1', 'pitch', 50).s1.pitch).toEqual([[0, 4], [0.5, 12], [1, 6]]);
    expect(shiftCurve(drawn, 's1', 'pitch', -50).s1.pitch).toEqual([[0, -12], [0.5, -4], [1, -10]]);
  });
  test('starts from level, and leaves nothing behind at zero', () => {
    const up = shiftCurve({}, 's2', 'weight', 0.2);
    expect(up).toEqual({ s2: { weight: [[0, 0.2]] } });
    expect(shiftCurve(up, 's2', 'weight', -0.2)).toEqual({});
  });
});

test('cancelling a gesture leaves no trace', () => {
  const store = new ProjectStore(createProject());
  const pitch = (value: number) => (project: ReturnType<typeof store.get>) =>
    changeNode(project, 'n0001', current => ({ ...current, voice: { ...current.voice, pitch: value } }));
  store.change(pitch(200));
  store.change(pitch(210));
  store.undo();
  const before = store.get();
  store.change(pitch(100), 'drag');
  store.change(pitch(110), 'drag');
  store.cancelGesture();
  expect(store.get()).toEqual(before);
  store.cancelGesture(); // nothing left to cancel
  expect(store.get()).toEqual(before);
  store.redo();
  expect(store.get().nodes.n0001.voice.pitch).toBe(210);
});

describe('the view', () => {
  test('zooming keeps the moment under the pointer still', () => {
    const view = { start: 1, span: 2 };
    const zoomed = viewOf(zoomAround(view, 5, 1.5, 2), 5);
    expect(zoomed.span).toBe(1);
    expect(xOf(1.5, zoomed, 400)).toBeCloseTo(xOf(1.5, view, 400));
  });
  test('stays inside the line, and returns to all of it', () => {
    expect(chooseView({ start: 4.5, span: 1 }, 5)).toEqual({ start: 4, span: 1 });
    expect(zoomAround({ start: 1, span: 2 }, 5, 1.5, 0.1)).toBeNull();
    expect(viewOf({ start: 4, span: 1 }, 3)).toEqual({ start: 2, span: 1 }); // the line got shorter
  });
  test('finds the nearest syllable, also in a silence', () => {
    const times = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
    expect([-1, 0.5, 1.4, 1.6, 9].map(seconds => syllableAt(times, seconds))).toEqual([0, 0, 0, 1, 1]);
  });
});
