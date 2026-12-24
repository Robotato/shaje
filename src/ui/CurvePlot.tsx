import { useEffect, useMemo, useRef, type KeyboardEvent, type RefObject } from 'react';
import { CURVE_NAMES, curvesToFrames, type Curve, type CurveName } from '../engine/curves.ts';
import type { Speech } from '../engine/speech.ts';
import type { TimeSpan } from '../engine/text-engine.ts';
import { FRAME_SECONDS } from '../engine/timing.ts';
import { frameParameters } from '../engine/voice.ts';
import { CURVE_RANGES, shiftCurve } from '../project/edit-curves.ts';
import type { ManualCurves } from '../project/effects.ts';
import { utteranceOf, type LineNode } from '../project/project.ts';
import { curvesInOrder, syllablesOf } from '../project/utterance.ts';
import { CURVE_LABELS, curveText, offsetText } from './curve-labels.ts';
import { secondsAt, xOf, zoomAround, chooseView, type ChosenView, type View } from './curve-view.ts';
import { useCurveGestures, type EditMode } from './use-curve-gestures.ts';

// Heights in pixels. Words go in a strip above the curves, and sounds in one below.
const STRIP = 26;
const CURVES_HEIGHT = 220;
const HEIGHT = CURVES_HEIGHT + 2 * STRIP;
const ZERO_Y = STRIP + CURVES_HEIGHT / 2;
/** Space between the highest value and the strip above it. */
const MARGIN = 8;

/** Rough width of one letter, to leave out labels that would not fit. */
const LETTER_WIDTH = 8.5;
const LABEL_INSET = 4;
const fits = (text: string, width: number) => text.length * LETTER_WIDTH + LABEL_INSET <= width;

interface CurvePlotProps {
  node: LineNode;
  speech: Speech;
  name: CurveName;
  mode: EditMode;
  view: View;
  width: number;
  /** The selected syllable's place among those spoken, or -1. */
  selected: number;
  /** The line showing where playback is. The parent moves it, so that playing does not redraw everything. */
  playhead: RefObject<SVGLineElement | null>;
  /** Whether a finger or the mouse is down on the plot. */
  onBusyRef(isBusy: RefObject<boolean>): void;
  setView(view: ChosenView): void;
  onSelect(spokenIndex: number): void;
  onEdit(edits: ManualCurves): void;
  onEditEnd(): void;
  onEditCancel(): void;
}

/** The curves over time. The one being edited is on top, and what it adds to is behind. */
export function CurvePlot({
  node, speech, name, mode, view, width, selected, playhead, onBusyRef, setView, onSelect, onEdit, onEditEnd, onEditCancel,
}: CurvePlotProps) {
  const svg = useRef<SVGSVGElement>(null);
  const { times, duration } = speech;
  const { words } = node.source;
  const syllables = useMemo(() => syllablesOf(words), [words]);
  const ids = useMemo(() => syllables.map(syllable => syllable.id), [syllables]);
  const label = CURVE_LABELS[name];

  const x = (seconds: number) => xOf(seconds, view, width);
  const yFor = (curve: CurveName) => (offset: number) => ZERO_Y - (offset / CURVE_LABELS[curve].extent) * (CURVES_HEIGHT / 2 - MARGIN);
  const y = yFor(name);
  const offsetAt = (pixelsDown: number) => ((ZERO_Y - pixelsDown) / (CURVES_HEIGHT / 2 - MARGIN)) * label.extent;

  const { handlers, isBusy } = useCurveGestures({
    mode, name, edits: node.edits, ids, times, duration, view, width, offsetAt, setView, onSelect, onEdit, onEditEnd, onEditCancel,
  });
  useEffect(() => onBusyRef(isBusy), [onBusyRef, isBusy]);
  useWheel(svg, view, duration, width, setView);

  const onKeyDown = (event: KeyboardEvent) => {
    if (selected < 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (direction) onEdit(shiftCurve(node.edits, ids[selected], name, direction * label.keyStep));
    else if (move) onSelect(Math.max(0, Math.min(ids.length - 1, selected + move)));
    else return;
    event.preventDefault();
  };

  const [, highest] = CURVE_RANGES[name];
  const isVisible = ({ start, end }: TimeSpan) => end >= view.start && start <= view.start + view.span;
  const selectedTime = times[selected];
  const others = CURVE_NAMES.filter(other => other !== name);
  return (
    <svg
      ref={svg}
      className={`curve-plot mode-${mode}`}
      width={width}
      height={HEIGHT}
      tabIndex={0}
      role="group"
      aria-label={`${label.name} curve. ${
        selected < 0 ? '' : `Syllable ${selected + 1} of ${ids.length}: ${curveText(name, node.edits[ids[selected]])}. `
      }Left and right arrows choose a syllable. Up and down arrows move it.`}
      onKeyDown={onKeyDown}
      onKeyUp={onEditEnd}
      {...handlers}
    >
      {/* The part above the loudest allowed value, if there is one. */}
      {highest < label.extent && <rect className="out-of-range" x={0} width={width} y={STRIP} height={y(highest) - STRIP} />}
      {selectedTime && (
        <rect className="selected-syllable" x={x(selectedTime.start)} width={x(selectedTime.end) - x(selectedTime.start)} y={0} height={HEIGHT} />
      )}
      {[label.extent, label.extent / 2, 0, -label.extent / 2, -label.extent].map(offset => (
        <line key={offset} className={offset ? 'grid' : 'zero'} x1={0} x2={width} y1={y(offset)} y2={y(offset)} />
      ))}
      <SyllableLabels node={node} times={times} x={x} isVisible={isVisible} />

      {name === 'pitch' && <ResultingPitch node={node} speech={speech} x={x} y={y} />}
      {others.map(other => (
        <path key={other} className={`curve faint curve-${other}`} d={curvePath(ids.map(id => node.edits[id]?.[other]), times, x, yFor(other), true)} />
      ))}
      <path className={`curve curve-${name}`} d={curvePath(ids.map(id => node.edits[id]?.[name]), times, x, y, false)} />

      {/* Values last, so curves do not cross them out. */}
      {[label.extent, 0, -label.extent].map(offset => (
        <text key={offset} className="scale" x={4} y={y(offset) + (offset > 0 ? 13 : -4)}>
          {offsetText(name, offset)}
        </text>
      ))}
      <line ref={playhead} className="playhead" y1={0} y2={HEIGHT} visibility="hidden" />
    </svg>
  );
}

/** One line per syllable, exactly as stored. */
function curvePath(
  curves: readonly (Curve | undefined)[],
  times: readonly TimeSpan[],
  x: (seconds: number) => number,
  y: (offset: number) => number,
  isBlankWithoutCurve: boolean,
): string {
  return curves
    .map((curve, i) => {
      if (!curve?.length && isBlankWithoutCurve) return '';
      const points: Curve = curve?.length ? curve : [[0, 0]];
      const { start, end } = times[i];
      // Curves are level before their first point and after their last.
      const complete = [[0, points[0][1]] as const, ...points, [1, points[points.length - 1][1]] as const];
      return complete.map(([position, offset], j) => `${j ? 'L' : 'M'}${x(start + position * (end - start)).toFixed(1)} ${y(offset).toFixed(1)}`).join('');
    })
    .join('');
}

/** Words above and sounds below, with a line between syllables. */
function SyllableLabels({ node, times, x, isVisible }: { node: LineNode; times: readonly TimeSpan[]; x(seconds: number): number; isVisible(time: TimeSpan): boolean }) {
  let next = 0;
  return node.source.words.map((word, wordIndex) => {
    const first = next;
    next += word.syllables.length;
    if (!word.syllables.length) return null;
    const wordTime = { start: times[first].start, end: times[next - 1].end };
    if (!isVisible(wordTime)) return null;
    const left = Math.max(0, x(wordTime.start));
    return (
      <g key={wordIndex}>
        {fits(word.text, x(wordTime.end) - left) && <text className="word" x={left + LABEL_INSET} y={STRIP - 8}>{word.text}</text>}
        {word.syllables.map((syllable, i) => {
          const { start, end } = times[first + i];
          return (
            <g key={syllable.id}>
              <line className={i ? 'syllable-edge' : 'word-edge'} x1={x(start)} x2={x(start)} y1={i ? STRIP : 0} y2={HEIGHT} />
              {fits(syllable.phones, x(end) - x(start)) && <text className="phones" x={x(start) + LABEL_INSET} y={HEIGHT - 8}>{syllable.phones}</text>}
            </g>
          );
        })}
        <line className="word-edge" x1={x(wordTime.end)} x2={x(wordTime.end)} y1={0} y2={HEIGHT} />
      </g>
    );
  });
}

/** The pitch the voice will really have, with the engine's melody, in semitones from the voice's own pitch. */
function ResultingPitch({ node, speech, x, y }: { node: LineNode; speech: Speech; x(seconds: number): number; y(semitones: number): number }) {
  const semitones = useMemo(() => {
    const offsets = curvesToFrames(curvesInOrder(utteranceOf(node)), speech.times, speech.frames.length);
    return speech.frames.map((frame, i) => {
      if (frame.voicing <= 1 || frame.pitch <= 0) return null; // no pitch to show
      const at = { pitch: offsets.pitch[i], loudness: 0, weight: 0, size: 0 };
      return 12 * Math.log2(frameParameters(frame, node.voice, at).f0 / node.voice.pitch);
    });
  }, [node, speech]);
  let isDrawing = false;
  let path = '';
  semitones.forEach((semitone, frame) => {
    if (semitone !== null) path += `${isDrawing ? 'L' : 'M'}${x(frame * FRAME_SECONDS).toFixed(1)} ${y(semitone).toFixed(1)}`;
    isDrawing = semitone !== null;
  });
  return <path className="resulting-pitch" d={path} />;
}

/** Ctrl and the wheel, or a trackpad pinch, zooms. Moving sideways scrolls. Otherwise the page scrolls as usual. */
function useWheel(svg: RefObject<SVGSVGElement | null>, view: View, duration: number, width: number, setView: (view: ChosenView) => void): void {
  useEffect(() => {
    const element = svg.current!;
    const onWheel = (event: WheelEvent) => {
      const sideways = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      const isZoom = event.ctrlKey || event.metaKey; // browsers report a trackpad pinch as Ctrl and the wheel
      const isPan = !isZoom && view.span < duration && Math.abs(sideways) >= Math.abs(event.shiftKey ? 0 : event.deltaY);
      if (!isZoom && !isPan) return;
      event.preventDefault();
      if (isZoom) {
        const moment = secondsAt(event.clientX - element.getBoundingClientRect().left, view, width);
        setView(zoomAround(view, duration, moment, Math.exp(-event.deltaY / 200)));
      } else {
        setView(chooseView({ ...view, start: view.start + (sideways / width) * view.span }, duration));
      }
    };
    // React's own wheel events cannot stop the page from scrolling.
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [svg, view, duration, width, setView]);
}
