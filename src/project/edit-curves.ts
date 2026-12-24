// Edits to the user's curves: moving a syllable's whole curve, and drawing.
import { readCurve, type Curve, type CurveName, type CurvePoint } from '../engine/curves.ts';
import type { TimeSpan } from '../engine/text-engine.ts';
import { FRAME_SECONDS } from '../engine/timing.ts';
import { clamp } from '../engine/voice.ts';
import type { ManualCurves } from './effects.ts';
import type { SyllableId } from './utterance.ts';

/** How far the user can push each curve, in the units of FrameOffsets. */
export const CURVE_RANGES: Record<CurveName, readonly [low: number, high: number]> = {
  pitch: [-12, 12],
  loudness: [-12, 9], // more than this is mostly clipping
  weight: [-0.6, 0.6],
  size: [-0.6, 0.6],
};

/** Finer than anyone can hear or point, so that files are not full of long decimals. */
const roundOffset = (offset: number) => Math.round(offset * 1000) / 1000 + 0; // + 0 turns -0 into 0
const roundPosition = (position: number) => Math.round(position * 10_000) / 10_000;

/** Replaces one curve. A curve that changes nothing is left out altogether. */
export function setCurve(edits: ManualCurves, id: SyllableId, name: CurveName, curve: Curve): ManualCurves {
  const { [id]: curves = {}, ...others } = edits;
  const { [name]: _replaced, ...rest } = curves;
  const changed = curve.some(([, offset]) => offset !== 0) ? { ...rest, [name]: curve } : rest;
  return Object.keys(changed).length ? { ...others, [id]: changed } : others;
}

/** Moves a syllable's whole curve up or down, stopping before any part of it leaves the range. */
export function shiftCurve(edits: ManualCurves, id: SyllableId, name: CurveName, amount: number): ManualCurves {
  const points = edits[id]?.[name];
  const curve: Curve = points?.length ? points : [[0, 0]];
  const offsets = curve.map(([, offset]) => offset);
  const [low, high] = CURVE_RANGES[name];
  // A curve from elsewhere may already be out of range. Then it can only move back toward it.
  const furthestDown = Math.min(0, low - Math.min(...offsets));
  const furthestUp = Math.max(0, high - Math.max(...offsets));
  const allowed = clamp(amount, furthestDown, furthestUp);
  return setCurve(edits, id, name, curve.map(([position, offset]) => [position, roundOffset(offset + allowed)] as const));
}

/** What has been drawn since the pointer went down: an offset for each 10 ms frame it has passed. */
export type Stroke = ReadonlyMap<number, number>;
export interface PenPosition {
  seconds: number;
  offset: number;
}

/** Continues a stroke in a straight line. Going back over a part replaces it. */
export function extendStroke(stroke: Stroke, from: PenPosition, to: PenPosition): Stroke {
  const extended = new Map(stroke);
  const first = from.seconds / FRAME_SECONDS;
  const last = to.seconds / FRAME_SECONDS;
  if (!stroke.size) extended.set(Math.round(first), from.offset); // where the pen first touched
  for (let frame = Math.ceil(Math.min(first, last)); frame <= Math.max(first, last); frame++) {
    const progress = last === first ? 1 : (frame - first) / (last - first);
    extended.set(frame, from.offset + (to.offset - from.offset) * progress);
  }
  extended.set(Math.round(last), to.offset); // so even a movement within one frame leaves a mark
  return extended;
}

/**
 * Lays a stroke over the curves as they were before it. Each syllable it crosses gets one point per frame where it was
 * drawn on, and keeps its old curve elsewhere. Anything drawn over a silence between syllables has nowhere to go.
 */
export function applyStroke(
  edits: ManualCurves,
  name: CurveName,
  stroke: Stroke,
  ids: readonly SyllableId[],
  times: readonly TimeSpan[],
): ManualCurves {
  if (!stroke.size) return edits;
  const drawn: CurvePoint[] = [...stroke].sort((a, b) => a[0] - b[0]).map(([frame, offset]) => [frame * FRAME_SECONDS, offset]);
  const drawnStart = drawn[0][0];
  const drawnEnd = drawn[drawn.length - 1][0];
  const [low, high] = CURVE_RANGES[name];

  let result = edits;
  ids.forEach((id, i) => {
    const { start, end } = times[i];
    if (drawnEnd < start || drawnStart > end) return;
    const positionOf = (seconds: number) => (seconds - start) / (end - start);
    // Where the stroke crosses the edge of the syllable, the edge gets a point too.
    const from = Math.max(start, drawnStart);
    const to = Math.min(end, drawnEnd);
    const inside = drawn.filter(([seconds]) => seconds > from && seconds < to);
    const strokePoints = [from, ...inside.map(point => point[0]), to].map(seconds => [positionOf(seconds), readCurve(drawn, seconds)] as const);

    // The old curve carries on from one frame before the stroke and one frame after it.
    const old = edits[id]?.[name];
    const oneFrame = FRAME_SECONDS / (end - start);
    const oldEnd = positionOf(from) - oneFrame;
    const oldStart = positionOf(to) + oneFrame;
    const before = oldEnd < 0 ? [] : [...(old ?? []).filter(([position]) => position < oldEnd), [oldEnd, readCurve(old, oldEnd)] as const];
    const after = oldStart > 1 ? [] : [[oldStart, readCurve(old, oldStart)] as const, ...(old ?? []).filter(([position]) => position > oldStart)];

    const points = [...before, ...strokePoints, ...after].map(
      ([position, offset]) => [roundPosition(clamp(position, 0, 1)), roundOffset(clamp(offset, low, high))] as const,
    );
    // Rounding can put two points in the same place. Each must be further along than the last.
    result = setCurve(result, id, name, points.filter(([position], j) => j === 0 || position > points[j - 1][0]));
  });
  return result;
}
