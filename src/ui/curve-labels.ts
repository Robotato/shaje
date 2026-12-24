// What the curves are called on screen, and how their values are written.
import { readCurve, type CurveName, type SyllableCurves } from '../engine/curves.ts';
import { fullnessOf, type Fullness } from '../engine/fullness.ts';
import { clamp, type VoiceSettings } from '../engine/voice.ts';

interface CurveLabel {
  name: string;
  /** How far the plot reaches above and below zero. */
  extent: number;
  /** One press of an arrow key. */
  keyStep: number;
  /** Turns an offset into the number shown. Size and weight are shown out of 100, like their sliders. */
  shown: number;
  decimals: number;
  unit: string;
}

export const CURVE_LABELS: Record<CurveName, CurveLabel> = {
  pitch: { name: 'Pitch', extent: 12, keyStep: 0.5, shown: 1, decimals: 1, unit: ' semitones' },
  loudness: { name: 'Loudness', extent: 12, keyStep: 1, shown: 1, decimals: 1, unit: ' dB' },
  weight: { name: 'Weight', extent: 0.6, keyStep: 0.05, shown: 100, decimals: 0, unit: '' },
  size: { name: 'Size', extent: 0.6, keyStep: 0.05, shown: 100, decimals: 0, unit: '' },
};

const signed = (value: number, decimals: number) => {
  const rounded = Number(value.toFixed(decimals));
  return rounded > 0 ? `+${rounded}` : rounded < 0 ? `−${-rounded}` : '0';
};

/** An offset without its unit, such as "+2.5". */
export const offsetText = (name: CurveName, offset: number) => signed(offset * CURVE_LABELS[name].shown, CURVE_LABELS[name].decimals);

/** A syllable's curve in words: "+2.5 semitones", or "−1 to +3 semitones". */
export function curveText(name: CurveName, curves: SyllableCurves | undefined): string {
  const offsets = curves?.[name]?.map(([, offset]) => offset) ?? [0];
  const low = offsetText(name, Math.min(...offsets));
  const high = offsetText(name, Math.max(...offsets));
  return (low === high ? low : `${low} to ${high}`) + CURVE_LABELS[name].unit;
}

/** How full the voice is across a syllable. Mostly one word, but a curve can take it from "full" to "overfull". */
export function fullnessText(voice: VoiceSettings, curves: SyllableCurves | undefined): string {
  const PLACES = 20;
  const zones: Fullness[] = [];
  for (let i = 0; i <= PLACES; i++) {
    const at = (name: 'size' | 'weight') => clamp(voice[name] + readCurve(curves?.[name], i / PLACES), 0, 1);
    const zone = fullnessOf(at('size'), at('weight'));
    if (zone !== zones.at(-1)) zones.push(zone);
  }
  return zones.join(', then ');
}
