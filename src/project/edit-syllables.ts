// Edits to what is spoken: stress, sounds, length, phrase endings, and adding or removing syllables.
// Each takes a line and returns a new one. What the user sets is marked in setByUser, so editing the text can keep it.
import { isVowel, parsePronunciation, PronunciationError, type SpokenSyllable, type Stress } from '../engine/arpabet.ts';
import type { Ending } from '../engine/speech.ts';
import { readPronunciation } from '../engine/text-engine.ts';
import type { LineNode } from './project.ts';
import { newSyllables } from './read-line.ts';
import { syllablesOf, type Syllable, type SyllableId, type Word } from './utterance.ts';

/** What "add a syllable" adds: a weak "uh", as in "about". */
const ADDED_SYLLABLE: SpokenSyllable = { phones: 'AH', stress: 0 };

/** Adds a mark to a setByUser list, once. */
const marked = <Mark extends string>(marks: readonly Mark[], mark: Mark): Mark[] => [...new Set([...marks, mark])];

function changeWord(node: LineNode, wordIndex: number, change: (word: Word) => Word): LineNode {
  const words = node.source.words.map((word, i) => (i === wordIndex ? change(word) : word));
  return { ...node, source: { ...node.source, words } };
}

function changeSyllables(node: LineNode, change: (syllable: Syllable) => Syllable): LineNode {
  const words = node.source.words.map(word => ({ ...word, syllables: word.syllables.map(change) }));
  return { ...node, source: { ...node.source, words } };
}

const changeSyllable = (node: LineNode, id: SyllableId, change: (syllable: Syllable) => Syllable): LineNode =>
  changeSyllables(node, syllable => (syllable.id === id ? change(syllable) : syllable));

/** Forgets the curves of syllables that no longer exist. Their IDs are never used again, and undo restores both. */
function withoutCurves(node: LineNode, removed: readonly Syllable[]): LineNode {
  const removedIds = new Set(removed.map(syllable => syllable.id));
  return { ...node, edits: Object.fromEntries(Object.entries(node.edits).filter(([id]) => !removedIds.has(id))) };
}

const withStress = (syllable: Syllable, stress: Stress): Syllable => ({ ...syllable, stress, setByUser: marked(syllable.setByUser, 'stress') });

export const setStress = (node: LineNode, id: SyllableId, stress: Stress): LineNode => changeSyllable(node, id, syllable => withStress(syllable, stress));

/** Makes one syllable strong and every other one weak. */
export const stressOnly = (node: LineNode, id: SyllableId): LineNode => changeSyllables(node, syllable => withStress(syllable, syllable.id === id ? 1 : 0));

export const setLength = (node: LineNode, id: SyllableId, length: number): LineNode => changeSyllable(node, id, syllable => ({ ...syllable, length }));

export const setEnding = (node: LineNode, wordIndex: number, ending: Ending): LineNode =>
  changeWord(node, wordIndex, word => ({ ...word, ending, setByUser: marked(word.setByUser, 'ending') }));

/** Undoes stretching and drawing on one syllable. Its sounds, stress and the silence after it stay. */
export function resetDelivery(node: LineNode, id: SyllableId): LineNode {
  const { [id]: _removed, ...edits } = node.edits;
  return { ...setLength(node, id, 1), edits };
}

/**
 * Replaces a word's pronunciation, or throws a PronunciationError.
 *
 * With the same number of syllables, each keeps its length, silence and curves. Otherwise there is no telling which
 * new syllable corresponds to which old one, so they start fresh, and only the silence after the word stays.
 */
export function setWordPronunciation(node: LineNode, wordIndex: number, typed: string): LineNode {
  const spoken = readPronunciation(typed);
  const old = node.source.words[wordIndex].syllables;
  const setByUser = marked(node.source.words[wordIndex].setByUser, 'pronunciation');
  if (spoken.length === old.length) {
    // Stress is part of what was typed, so it no longer needs its own mark.
    const syllables = old.map((syllable, i): Syllable => ({ ...syllable, ...spoken[i], setByUser: [] }));
    return changeWord(node, wordIndex, word => ({ ...word, syllables, setByUser }));
  }
  const { nextSyllableNumber } = node.source;
  const silenceAfterWord = old.at(-1)?.silenceAfter ?? null;
  const syllables = newSyllables(spoken, nextSyllableNumber).map((syllable, i) =>
    i === spoken.length - 1 ? { ...syllable, silenceAfter: silenceAfterWord } : syllable,
  );
  const changed = changeWord(node, wordIndex, word => ({ ...word, syllables, setByUser }));
  return withoutCurves({ ...changed, source: { ...changed.source, nextSyllableNumber: nextSyllableNumber + spoken.length } }, old);
}

/** Replaces one syllable's sounds, or throws a PronunciationError. Stress changes only if a number was typed. */
export function setSyllableSounds(node: LineNode, wordIndex: number, id: SyllableId, typed: string): LineNode {
  const tokens = parsePronunciation(typed);
  const vowels = tokens.filter(token => isVowel(token.replace(/\d/, '')));
  if (vowels.length > 1) throw new PronunciationError('A syllable has only one vowel. Add another syllable, or change the whole word.');
  const stress = vowels[0].match(/\d/);
  const phones = tokens.map(token => token.replace(/\d/, '')).join(' ');
  const changed = changeWord(node, wordIndex, word => ({
    ...word,
    setByUser: marked(word.setByUser, 'pronunciation'),
    syllables: word.syllables.map(syllable => (syllable.id === id ? { ...syllable, phones } : syllable)),
  }));
  return stress ? setStress(changed, id, Number(stress[0]) as Stress) : changed;
}

/** Adds a syllable to a word, after the given one, or as its first if it has none. */
export function addSyllable(node: LineNode, wordIndex: number, after: SyllableId | null): LineNode {
  const { nextSyllableNumber } = node.source;
  const [added] = newSyllables([ADDED_SYLLABLE], nextSyllableNumber);
  const changed = changeWord(node, wordIndex, word => ({
    ...word,
    setByUser: marked(word.setByUser, 'pronunciation'),
    syllables: after === null
      ? [added]
      : word.syllables.flatMap(syllable =>
          // The new syllable goes before any silence, so that a silence after a word stays after it.
          syllable.id === after ? [{ ...syllable, silenceAfter: null }, { ...added, silenceAfter: syllable.silenceAfter }] : [syllable],
        ),
  }));
  return { ...changed, source: { ...changed.source, nextSyllableNumber: nextSyllableNumber + 1 } };
}

/** Removes a syllable. A silence the user set after it moves to the syllable before, unless that has its own. */
export function removeSyllable(node: LineNode, wordIndex: number, id: SyllableId): LineNode {
  const all = syllablesOf(node.source.words);
  const position = all.findIndex(syllable => syllable.id === id);
  const removed = all[position];
  const before = all[position - 1];
  const changed = changeWord(node, wordIndex, word => ({
    ...word,
    setByUser: marked(word.setByUser, 'pronunciation'),
    syllables: word.syllables.filter(syllable => syllable.id !== id),
  }));
  const withSilence = before && before.silenceAfter === null ? changeSyllable(changed, before.id, s => ({ ...s, silenceAfter: removed.silenceAfter })) : changed;
  return withoutCurves(withSilence, [removed]);
}
