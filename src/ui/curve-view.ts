// The arithmetic of the curve window's view: which part of the line is showing, and where a moment falls on screen.
import type { TimeSpan } from '../engine/text-engine.ts';
import { clamp } from '../engine/voice.ts';

/** The part of the line on screen, in seconds. */
export interface View {
  start: number;
  span: number;
}
/** What the user chose to look at. Null means the whole line, even when its length changes. */
export type ChosenView = View | null;

/** Close enough for each 10 ms step to be about 20 pixels wide on a phone. */
const SMALLEST_SPAN = 0.18;

export const viewOf = (chosen: ChosenView, duration: number): View => (chosen ? keepInside(chosen, duration) : { start: 0, span: duration });

export const allowedSpan = (span: number, duration: number) => clamp(span, Math.min(SMALLEST_SPAN, duration), duration);

function keepInside({ start, span }: View, duration: number): View {
  const fitted = allowedSpan(span, duration);
  return { start: clamp(start, 0, duration - fitted), span: fitted };
}

/** Turns a view into a choice, going back to "the whole line" once all of it is showing. */
export function chooseView(view: View, duration: number): ChosenView {
  const inside = keepInside(view, duration);
  return inside.span >= duration * 0.999 ? null : inside;
}

/** Shows more or less, keeping the given moment where it is on screen. A factor above 1 zooms in. */
export function zoomAround(view: View, duration: number, moment: number, factor: number): ChosenView {
  const span = allowedSpan(view.span / factor, duration);
  return chooseView({ start: moment - ((moment - view.start) * span) / view.span, span }, duration);
}

export const xOf = (seconds: number, view: View, width: number) => ((seconds - view.start) / view.span) * width;
export const secondsAt = (x: number, view: View, width: number) => view.start + (x / width) * view.span;

/** The syllable nearest a moment. */
export function syllableAt(times: readonly TimeSpan[], seconds: number): number {
  const next = times.findIndex((time, i) => i === times.length - 1 || seconds < (time.end + times[i + 1].start) / 2);
  return Math.max(0, next);
}
