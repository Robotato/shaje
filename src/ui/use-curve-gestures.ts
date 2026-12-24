// Pointers on the curve plot. One finger or the mouse edits, and two fingers move the view.
import { useRef, type PointerEvent, type RefObject } from 'react';
import type { CurveName } from '../engine/curves.ts';
import type { TimeSpan } from '../engine/text-engine.ts';
import { clamp } from '../engine/voice.ts';
import { applyStroke, CURVE_RANGES, extendStroke, shiftCurve, type PenPosition, type Stroke } from '../project/edit-curves.ts';
import type { ManualCurves } from '../project/effects.ts';
import type { SyllableId } from '../project/utterance.ts';
import { allowedSpan, chooseView, secondsAt, syllableAt, type ChosenView, type View } from './curve-view.ts';

export type EditMode = 'shift' | 'draw';

/** A pointer that moves less than this is a tap, which selects and never edits. */
const TAP_PIXELS = 3;
/** Fingers never land at the same instant. A second one within this time means the first was not editing. */
const SECOND_FINGER_MS = 300;

interface Place {
  x: number;
  y: number;
}

type Gesture =
  | { kind: 'edit'; pointer: number; startedAt: number; from: Place; last: Place; hasMoved: boolean; editsBefore: ManualCurves; stroke: Stroke }
  | { kind: 'move view'; viewBefore: View; middle: number; distance: number }
  /** Left over after two fingers: a finger still down does nothing until it lifts. */
  | { kind: 'finished' };

interface CurveGestures {
  mode: EditMode;
  name: CurveName;
  edits: ManualCurves;
  ids: readonly SyllableId[];
  times: readonly TimeSpan[];
  duration: number;
  view: View;
  width: number;
  offsetAt(y: number): number;
  setView(view: ChosenView): void;
  onSelect(syllable: number): void;
  onEdit(edits: ManualCurves): void;
  onEditEnd(): void;
  onEditCancel(): void;
}

export interface PlotPointerHandlers {
  onPointerDown(event: PointerEvent<SVGSVGElement>): void;
  onPointerMove(event: PointerEvent<SVGSVGElement>): void;
  onPointerUp(event: PointerEvent<SVGSVGElement>): void;
  onPointerCancel(event: PointerEvent<SVGSVGElement>): void;
}

export function useCurveGestures(plot: CurveGestures): { handlers: PlotPointerHandlers; isBusy: RefObject<boolean> } {
  const pointers = useRef(new Map<number, Place>());
  const gesture = useRef<Gesture | null>(null);
  const isBusy = useRef(false);

  const placeOf = (event: { clientX: number; clientY: number }, svg: SVGSVGElement): Place => {
    const box = svg.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const penAt = ({ x, y }: Place): PenPosition => ({
    seconds: secondsAt(x, plot.view, plot.width),
    offset: clamp(plot.offsetAt(y), ...CURVE_RANGES[plot.name]),
  });
  const syllableUnder = ({ x }: Place) => syllableAt(plot.times, secondsAt(x, plot.view, plot.width));

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return { middle: (a.x + b.x) / 2, distance: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (pointers.current.size === 2) return; // a third finger does nothing
    const place = placeOf(event, event.currentTarget);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, place);
    isBusy.current = true;

    if (pointers.current.size === 1) {
      gesture.current = {
        kind: 'edit', pointer: event.pointerId, startedAt: event.timeStamp, from: place, last: place, hasMoved: false, editsBefore: plot.edits, stroke: new Map(),
      };
      return;
    }
    const first = gesture.current;
    if (first?.kind !== 'edit') return;
    if (first.hasMoved) {
      if (event.timeStamp - first.startedAt > SECOND_FINGER_MS) return; // a deliberate edit, so carry on with it
      plot.onEditCancel();
    }
    gesture.current = { kind: 'move view', viewBefore: plot.view, ...spread() };
  };

  const edit = (current: Gesture & { kind: 'edit' }, places: Place[]) => {
    const latest = places[places.length - 1];
    if (!current.hasMoved) {
      if (Math.hypot(latest.x - current.from.x, latest.y - current.from.y) < TAP_PIXELS) return;
      current.hasMoved = true;
      plot.onSelect(syllableUnder(current.from));
    }
    if (plot.mode === 'shift') {
      const amount = plot.offsetAt(latest.y) - plot.offsetAt(current.from.y);
      plot.onEdit(shiftCurve(current.editsBefore, plot.ids[syllableUnder(current.from)], plot.name, amount));
    } else {
      for (const place of places) {
        current.stroke = extendStroke(current.stroke, penAt(current.last), penAt(place));
        current.last = place;
      }
      plot.onEdit(applyStroke(current.editsBefore, plot.name, current.stroke, plot.ids, plot.times));
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const svg = event.currentTarget;
    pointers.current.set(event.pointerId, placeOf(event, svg));
    const current = gesture.current;
    if (current?.kind === 'edit' && current.pointer === event.pointerId) {
      // Browsers report movement once per screen refresh. The points in between keep a quick stroke smooth.
      const detailed = event.nativeEvent.getCoalescedEvents?.() ?? [];
      edit(current, (detailed.length ? detailed : [event]).map(point => placeOf(point, svg)));
    } else if (current?.kind === 'move view' && pointers.current.size === 2) {
      const { middle, distance } = spread();
      const { viewBefore } = current;
      const span = allowedSpan((viewBefore.span * current.distance) / distance, plot.duration);
      const held = secondsAt(current.middle, viewBefore, plot.width); // the moment that stays between the fingers
      plot.setView(chooseView({ start: held - (middle / plot.width) * span, span }, plot.duration));
    }
  };

  const lift = (event: PointerEvent<SVGSVGElement>, wasInterrupted: boolean) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const current = gesture.current;
    if (current?.kind === 'edit' && current.pointer === event.pointerId) {
      if (wasInterrupted) plot.onEditCancel();
      else if (current.hasMoved) plot.onEditEnd();
      else plot.onSelect(syllableUnder(current.from));
      gesture.current = { kind: 'finished' };
    } else if (current?.kind === 'move view') {
      gesture.current = { kind: 'finished' };
    }
    if (!pointers.current.size) {
      gesture.current = null;
      isBusy.current = false;
    }
  };

  return {
    isBusy,
    handlers: { onPointerDown, onPointerMove, onPointerUp: event => lift(event, false), onPointerCancel: event => lift(event, true) },
  };
}
