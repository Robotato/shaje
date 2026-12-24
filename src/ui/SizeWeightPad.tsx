import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { FULLNESS_MARGIN } from '../engine/fullness.ts';
import { clamp } from '../engine/voice.ts';

/** The pad is drawn on a 100 by 100 grid. The ring stays this far from the edges at its extremes. */
const INSET = 13;
const toGrid = (value: number) => INSET + value * (100 - 2 * INSET);
const fromGrid = (grid: number) => clamp((grid - INSET) / (100 - 2 * INSET), 0, 1);

const COLOR_STEPS = 16;
const KEY_STEP = 0.02;

interface SizeWeightPadProps {
  size: number;
  weight: number;
  onChange(size: number, weight: number): void;
  onRelease(): void;
}

/** Size runs left to right and weight bottom to top. A wider ring is a larger voice, and a thicker one is heavier. */
export function SizeWeightPad({ size, weight, onChange, onRelease }: SizeWeightPadProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => paintColors(canvas.current!), []);

  const moveTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onChange(fromGrid((100 * (event.clientX - box.left)) / box.width), 1 - fromGrid((100 * (event.clientY - box.top)) / box.height));
  };
  const moveByKey = (event: KeyboardEvent) => {
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    onChange(clamp(size + step[0] * KEY_STEP, 0, 1), clamp(weight + step[1] * KEY_STEP, 0, 1));
  };

  const ring = { cx: toGrid(size), cy: 100 - toGrid(weight), r: 3.5 + 6.5 * size };
  const thickness = 0.8 + 3.4 * weight;
  return (
    <div
      className="pad"
      role="group"
      tabIndex={0}
      aria-label={`Size ${Math.round(size * 100)}, weight ${Math.round(weight * 100)}. Use the arrow keys to change them.`}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        moveTo(event);
      }}
      onPointerMove={event => event.currentTarget.hasPointerCapture(event.pointerId) && moveTo(event)}
      onPointerUp={onRelease}
      onPointerCancel={onRelease}
      onKeyDown={moveByKey}
      onKeyUp={onRelease}
    >
      <canvas ref={canvas} width={COLOR_STEPS} height={COLOR_STEPS} />
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {[-FULLNESS_MARGIN, FULLNESS_MARGIN].map(excess => (
          <line key={excess} className="zone-edge" x1={toGrid(0)} y1={100 - toGrid(excess)} x2={toGrid(1)} y2={100 - toGrid(1 + excess)} />
        ))}
        <text x="27" y="24">overfull</text>
        <text x="73" y="82">underfull</text>
        <circle className="ring-edge" {...ring} strokeWidth={thickness + 1.2} />
        <circle className="ring" {...ring} strokeWidth={thickness} />
      </svg>
    </div>
  );
}

/** Blends the four corner colors in chunky steps. */
function paintColors(canvas: HTMLCanvasElement): void {
  const style = getComputedStyle(canvas);
  const corner = (name: string) => style.getPropertyValue(name).trim().match(/[\da-f]{2}/gi)!.map(part => parseInt(part, 16));
  const smallHeavy = corner('--pad-small-heavy');
  const largeHeavy = corner('--pad-large-heavy');
  const smallLight = corner('--pad-small-light');
  const largeLight = corner('--pad-large-light');
  const context = canvas.getContext('2d')!;
  for (let y = 0; y < COLOR_STEPS; y++) {
    for (let x = 0; x < COLOR_STEPS; x++) {
      const large = x / (COLOR_STEPS - 1);
      const heavy = 1 - y / (COLOR_STEPS - 1);
      const mixed = [0, 1, 2].map(
        i => heavy * ((1 - large) * smallHeavy[i] + large * largeHeavy[i]) + (1 - heavy) * ((1 - large) * smallLight[i] + large * largeLight[i]),
      );
      context.fillStyle = `rgb(${mixed.map(Math.round).join()})`;
      context.fillRect(x, y, 1, 1);
    }
  }
}
