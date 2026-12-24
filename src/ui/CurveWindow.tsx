import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CURVE_NAMES, type CurveName } from '../engine/curves.ts';
import type { Speech } from '../engine/speech.ts';
import { setCurve } from '../project/edit-curves.ts';
import type { ManualCurves } from '../project/effects.ts';
import { utteranceOf, type LineNode, type NodeId } from '../project/project.ts';
import { speechOf } from '../project/utterance.ts';
import { useNode, usePlayerStatus, useServices } from './app-context.ts';
import { Choice } from './Choice.tsx';
import { CURVE_LABELS, curveText, fullnessText } from './curve-labels.ts';
import { chooseView, viewOf, xOf, zoomAround, type ChosenView, type View } from './curve-view.ts';
import { CurvePlot } from './CurvePlot.tsx';
import { findSelected, selectionOf, spokenIndexOf, type Selection } from './selection.ts';
import type { EditMode } from './use-curve-gestures.ts';

const CURVE_OPTIONS = CURVE_NAMES.map((name): [CurveName, string] => [name, CURVE_LABELS[name].name]);
const MODE_OPTIONS: [EditMode, string][] = [['shift', 'Syllable shift'], ['draw', 'Draw']];
const HINTS: Record<EditMode, string> = {
  shift: 'Drag a syllable up or down to move its whole curve.',
  draw: 'Draw across the line. At zero, the voice stays as it was.',
};
const ZOOM_STEP = 1.6;

interface CurveWindowProps {
  id: NodeId;
  selection: Selection;
  onSelect(selection: Selection): void;
}

/** Where pitch, loudness, weight and size are changed over time. */
export function CurveWindow({ id, selection, onSelect }: CurveWindowProps) {
  const { node, change, endGesture, cancelGesture } = useNode(id);
  const [name, setName] = useState<CurveName>('pitch');
  const [mode, setMode] = useState<EditMode>('shift');
  const [chosenView, setChosenView] = useState<ChosenView>(null);
  const [follow, setFollow] = useFollowSetting();
  const [frame, width] = useWidth();
  const speech = useSpeech(node);
  const { words } = node.source;
  const selected = findSelected(words, selection);

  const view = viewOf(chosenView, speech?.duration ?? 1);
  const isBusy = useRef<RefObject<boolean> | null>(null);
  const keepBusyRef = useCallback((ref: RefObject<boolean>) => void (isBusy.current = ref), []);
  const playhead = usePlayhead({ view, width, duration: speech?.duration ?? 1, follow, isBusy, setView: setChosenView });

  const edit = (edits: ManualCurves) => change(current => ({ ...current, edits }), `curve ${name}`);
  const syllable = selected.syllableHere;
  const curves = syllable && node.edits[syllable.id];
  const place = selected.wordHere && selected.wordHere.syllables.length > 1 ? `, syllable ${selected.syllable + 1}` : '';

  return (
    <section className="curve-window" aria-labelledby="curves-heading">
      <h2 id="curves-heading">Curves</h2>
      <div className="curve-choices">
        <div className="curve-names">
          <Choice label="Curve" options={CURVE_OPTIONS} value={name} onChange={setName} />
        </div>
        <Choice label="Drag to" options={MODE_OPTIONS} value={mode} onChange={setMode} />
      </div>
      <div className="plot-frame" ref={frame}>
        {speech && width > 0 ? (
          <CurvePlot
            node={node}
            speech={speech}
            name={name}
            mode={mode}
            view={view}
            width={width}
            selected={spokenIndexOf(words, selected)}
            playhead={playhead}
            onBusyRef={keepBusyRef}
            setView={setChosenView}
            onSelect={index => onSelect(selectionOf(words, index))}
            onEdit={edit}
            onEditEnd={endGesture}
            onEditCancel={cancelGesture}
          />
        ) : (
          <p className="soft">Curves appear here once there is something to say.</p>
        )}
      </div>
      {speech && (
        <>
          <ViewControls view={view} duration={speech.duration} setView={setChosenView} follow={follow} setFollow={setFollow} />
          <p className="soft">
            {HINTS[mode]} {name === 'pitch' && 'The thin gray line is the resulting pitch.'}
          </p>
          {syllable && (
            <div className="row">
              <p className="curve-readout">
                <strong>“{selected.wordHere!.text}”{place}:</strong> {CURVE_LABELS[name].name.toLowerCase()} {curveText(name, curves)}. The voice is{' '}
                {fullnessText(node.voice, curves)} here.
              </p>
              <button
                type="button"
                disabled={!curves?.[name]}
                onClick={() => change(current => ({ ...current, edits: setCurve(current.edits, syllable.id, name, []) }))}
              >
                Clear {CURVE_LABELS[name].name.toLowerCase()} here
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

interface ViewControlsProps {
  view: View;
  duration: number;
  setView(view: ChosenView): void;
  follow: boolean;
  setFollow(follow: boolean): void;
}

/** Buttons for what fingers and the wheel also do, and a slider to move along the line when zoomed in. */
function ViewControls({ view, duration, setView, follow, setFollow }: ViewControlsProps) {
  const isZoomed = view.span < duration;
  const zoom = (factor: number) => setView(zoomAround(view, duration, view.start + view.span / 2, factor));
  return (
    <div className="view-controls">
      <div className="row">
        <button type="button" className="icon" aria-label="Zoom out" title="Zoom out" disabled={!isZoomed} onClick={() => zoom(1 / ZOOM_STEP)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
        <button type="button" className="icon" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(ZOOM_STEP)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
        </button>
        <button type="button" disabled={!isZoomed} onClick={() => setView(null)}>
          Whole line
        </button>
      </div>
      <input
        type="range"
        className="scroll"
        aria-label="Scroll along the line"
        aria-valuetext={`${view.start.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        disabled={!isZoomed}
        min={0}
        max={Math.max(0.001, duration - view.span)}
        step={0.001}
        value={view.start}
        onChange={event => setView(chooseView({ ...view, start: Number(event.target.value) }, duration))}
      />
      <label className="check">
        <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} />
        Follow playback
      </label>
    </div>
  );
}

/** The line's timing, or null if there is nothing to say. If it cannot be spoken, the playback bar says so. */
function useSpeech(node: LineNode): Speech | null {
  const { source, voice } = node;
  return useMemo(() => {
    try {
      return speechOf(utteranceOf(node));
    } catch {
      return null;
    }
    // Drawing changes the node but not its timing.
  }, [source.words, voice.speed]);
}

/** Watches how wide an element is, so what is inside can be drawn in real pixels. */
function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  return [element, width];
}

const FOLLOW_KEY = 'shaje-follow-playback';

/** Whether to follow playback. A preference of this browser, not part of the project. */
function useFollowSetting(): [boolean, (follow: boolean) => void] {
  const [follow, setFollow] = useState(() => {
    try {
      return localStorage.getItem(FOLLOW_KEY) !== 'off';
    } catch {
      return true; // storage can be turned off
    }
  });
  const choose = (chosen: boolean) => {
    setFollow(chosen);
    try {
      localStorage.setItem(FOLLOW_KEY, chosen ? 'on' : 'off');
    } catch {
      // It still works until the page is closed.
    }
  };
  return [follow, choose];
}

interface PlayheadOptions {
  view: View;
  width: number;
  duration: number;
  follow: boolean;
  /** Whether the user is touching the plot. The view must not move under their finger. */
  isBusy: RefObject<RefObject<boolean> | null>;
  setView(view: ChosenView): void;
}

/** Moves the playhead while playing, and turns the page when it nears the edge. Returns a ref for the line to move. */
function usePlayhead(options: PlayheadOptions): RefObject<SVGLineElement | null> {
  const { player } = useServices();
  const { isPlaying } = usePlayerStatus();
  const line = useRef<SVGLineElement>(null);
  const latest = useRef(options);
  useEffect(() => void (latest.current = options));

  useEffect(() => {
    if (!isPlaying) return;
    let request = 0;
    const draw = () => {
      request = requestAnimationFrame(draw);
      const { view, width, duration, follow, isBusy, setView } = latest.current;
      const x = xOf(player.position, view, width);
      line.current?.setAttribute('transform', `translate(${x.toFixed(1)} 0)`);
      line.current?.setAttribute('visibility', 'visible');
      const isOut = x < 0 || x > width * 0.92;
      const canTurn = player.position < view.start || view.start + view.span < duration - 1e-6;
      if (follow && isOut && canTurn && !isBusy.current?.current) setView(chooseView({ ...view, start: player.position - view.span * 0.08 }, duration));
    };
    draw();
    return () => {
      cancelAnimationFrame(request);
      line.current?.setAttribute('visibility', 'hidden');
    };
  }, [isPlaying, player]);
  return line;
}
