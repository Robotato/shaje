// What every effect has in common, and the one that is always present.
import { CURVE_NAMES, type SyllableCurves } from '../engine/curves.ts';
import { addCurve, syllablesOf, type SyllableId, type Utterance } from './utterance.ts';

export interface Effect<Settings> {
  /** Returns a new Utterance. Must not modify the one it is given. */
  apply(utterance: Utterance, settings: Settings): Utterance;
}

/** The curves a user has drawn. Those for a missing syllable are kept, and return if the syllable does. */
export type ManualCurves = Readonly<Record<SyllableId, SyllableCurves>>;

/** Adds the user's curves to whatever is underneath. Always the last effect on a node. */
export const manualEdits: Effect<ManualCurves> = {
  apply(utterance, curves) {
    let result = utterance;
    for (const { id } of syllablesOf(utterance.words)) {
      for (const name of CURVE_NAMES) {
        const curve = curves[id]?.[name];
        if (curve?.length) result = addCurve(result, id, name, curve);
      }
    }
    return result;
  },
};
