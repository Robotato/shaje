import { useId } from 'react';

interface SliderProps {
  label: string;
  value: number;
  range: readonly [low: number, high: number];
  step: number;
  /** The value as words, such as "175 Hz". */
  display: string;
  isVertical?: boolean;
  onChange(value: number): void;
  /** The user let go, so the next change is a new step to undo. */
  onRelease(): void;
}

export function Slider({ label, value, range, step, display, isVertical, onChange, onRelease }: SliderProps) {
  const id = useId();
  return (
    <div className={isVertical ? 'slider vertical' : 'slider'}>
      <label htmlFor={id}>
        {label} <output htmlFor={id}>{display}</output>
      </label>
      <input
        id={id}
        type="range"
        min={range[0]}
        max={range[1]}
        step={step}
        value={value}
        aria-valuetext={display}
        aria-orientation={isVertical ? 'vertical' : undefined}
        onChange={event => onChange(Number(event.target.value))}
        onPointerUp={onRelease}
        onKeyUp={onRelease}
        onBlur={onRelease}
      />
    </div>
  );
}
