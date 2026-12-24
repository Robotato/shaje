// Curves: changes in delivery across a syllable, stored as drawn and interpolated when read.
import type { TimeSpan } from './text-engine.ts';
import { FRAME_SECONDS } from './timing.ts';

/** What a curve can change. Units are in FrameOffsets. */
export const CURVE_NAMES = ['pitch', 'loudness', 'weight', 'size'] as const;
export type CurveName = (typeof CURVE_NAMES)[number];

/** Position within the syllable from 0 to 1, then the offset there. */
export type CurvePoint = readonly [position: number, offset: number];
/** Points in order of position. */
export type Curve = readonly CurvePoint[];
export type SyllableCurves = Readonly<Partial<Record<CurveName, Curve>>>;

/** One offset per 10 ms frame, for each curve. */
export type FrameCurves = Record<CurveName, Float32Array>;

/** The offset at a position. Straight lines between points; level before the first and after the last. */
export function readCurve(curve: Curve | undefined, position: number): number {
  if (!curve?.length) return 0;
  const next = curve.findIndex(point => point[0] > position);
  if (next === 0) return curve[0][1];
  if (next === -1) return curve[curve.length - 1][1];
  const [fromPosition, fromOffset] = curve[next - 1];
  const [toPosition, toOffset] = curve[next];
  return fromOffset + ((toOffset - fromOffset) * (position - fromPosition)) / (toPosition - fromPosition);
}

/** Adds two curves exactly: a sum of straight lines only bends where one of them does. */
export function addCurves(a: Curve | undefined, b: Curve | undefined): Curve {
  if (!a?.length) return b ?? [];
  if (!b?.length) return a;
  const positions = [...new Set([...a, ...b].map(point => point[0]))].sort((x, y) => x - y);
  return positions.map(position => [position, readCurve(a, position) + readCurve(b, position)] as const);
}

/** Half the time over which neighbouring syllables blend into each other. */
const HALF_BLEND_SECONDS = 0.02;

/** Reads every syllable's curves at every frame. */
export function curvesToFrames(curves: readonly SyllableCurves[], times: readonly TimeSpan[], frameCount: number): FrameCurves {
  const frames = {} as FrameCurves;
  for (const name of CURVE_NAMES) frames[name] = oneCurveToFrames(curves.map(c => c[name]), times, frameCount);
  return frames;
}

function oneCurveToFrames(curves: (Curve | undefined)[], times: readonly TimeSpan[], frameCount: number): Float32Array {
  const frames = new Float32Array(frameCount);
  if (!curves.some(curve => curve?.length)) return frames;

  // Syllables hand over in the middle of the silence between them, or where they touch.
  const joins = times.slice(1).map((time, i) => (times[i].end + time.start) / 2);
  let syllable = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    const t = frame * FRAME_SECONDS;
    while (syllable < joins.length && t >= joins[syllable]) syllable++;
    const { start, end } = times[syllable];
    const position = Math.min(1, Math.max(0, (t - start) / (end - start)));
    frames[frame] = readCurve(curves[syllable], position);
  }

  // Close the step at each join by moving both sides toward its middle. This keeps drawn detail, unlike smoothing.
  joins.forEach((join, i) => {
    const step = readCurve(curves[i + 1], 0) - readCurve(curves[i], 1);
    if (!step) return;
    const first = Math.max(0, Math.ceil((join - HALF_BLEND_SECONDS) / FRAME_SECONDS));
    const last = Math.min(frameCount - 1, Math.floor((join + HALF_BLEND_SECONDS) / FRAME_SECONDS));
    for (let frame = first; frame <= last; frame++) {
      const distance = (frame * FRAME_SECONDS - join) / HALF_BLEND_SECONDS; // -1 to 1
      const pull = (step / 2) * (1 - Math.abs(distance));
      frames[frame] += distance < 0 ? pull : -pull;
    }
  });
  return frames;
}
