/** How far weight may stray from size before the voice sounds wrong. Chosen by ear, not measured. */
export const FULLNESS_MARGIN = 0.18;

export type Fullness = 'overfull' | 'full' | 'underfull';

/** Whether the vocal folds are heavier or lighter than suits a vocal tract of this size. */
export function fullnessOf(size: number, weight: number): Fullness {
  const excess = weight - size;
  if (excess > FULLNESS_MARGIN) return 'overfull';
  if (excess < -FULLNESS_MARGIN) return 'underfull';
  return 'full';
}
