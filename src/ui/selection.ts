// Which syllable is being edited, shared by the syllable row and the curve window.
import type { Syllable, Word } from '../project/utterance.ts';

/**
 * A place in the line, not a syllable ID, so that the selection stays put when a word is given new syllables. The
 * line can change underneath it, so read it with `findSelected`.
 */
export interface Selection {
  word: number;
  syllable: number;
}
export const FIRST_SYLLABLE: Selection = { word: 0, syllable: 0 };

export interface Selected extends Selection {
  /** Missing only if the line has no words at all. */
  wordHere: Word | undefined;
  /** Missing if the word is shown but not spoken. */
  syllableHere: Syllable | undefined;
}

/** What is selected now: the nearest place that exists. */
export function findSelected(words: readonly Word[], selection: Selection): Selected {
  const word = Math.max(0, Math.min(selection.word, words.length - 1));
  const wordHere = words[word];
  const syllable = Math.max(0, Math.min(selection.syllable, (wordHere?.syllables.length ?? 0) - 1));
  return { word, syllable, wordHere, syllableHere: wordHere?.syllables[syllable] };
}

/** The selected syllable's place among all those spoken, or -1 if the selected word is not spoken. */
export function spokenIndexOf(words: readonly Word[], { word, syllable, syllableHere }: Selected): number {
  if (!syllableHere) return -1;
  return words.slice(0, word).reduce((count, { syllables }) => count + syllables.length, 0) + syllable;
}

/** The reverse: where the nth spoken syllable is. */
export function selectionOf(words: readonly Word[], spokenIndex: number): Selection {
  let syllable = spokenIndex;
  const word = words.findIndex(({ syllables }) => {
    if (syllable < syllables.length) return true;
    syllable -= syllables.length;
    return false;
  });
  return { word, syllable };
}
