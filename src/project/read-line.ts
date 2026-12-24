// Text -> displayed words, each with the syllables spoken for it.
import { readEnglish } from '../engine/text-engine.ts';
import type { SpokenSyllable } from '../engine/arpabet.ts';
import type { Ending } from '../engine/speech.ts';
import type { Syllable, Word } from './utterance.ts';

/** Titles end in a full stop that does not end a phrase, and the engine reads "Dr." as "Drive". */
const TITLES: Record<string, string> = { 'dr.': 'Doctor', 'mr.': 'Mister', 'mrs.': 'Mrs', 'ms.': 'Ms', 'prof.': 'Professor', 'st.': 'Saint' };

// A dash ends a word even without spaces around it, except between digits, as in "10–20".
const DASH = /(?:—|--+|(?<!\d)–|–(?!\d))/;
const AFTER_DASH = new RegExp(`(?<=${DASH.source})(?!-)`, 'g');
const ENDS_WITH_DASH = new RegExp(`${DASH.source}$`);
const CLOSING_MARKS = /["'”’»)\]]+$/;
const HAS_CONTENT = /[\p{L}\p{N}\p{S}&@#%]/u;

/** Splits text into displayed words. Loose punctuation joins the word before it, or the first word. */
export function splitWords(text: string): string[] {
  const words: string[] = [];
  let opening = '';
  for (const piece of text.replace(AFTER_DASH, ' ').split(/\s+/).filter(Boolean)) {
    if (HAS_CONTENT.test(piece)) {
      words.push(opening + piece);
      opening = '';
    } else if (words.length) {
      words[words.length - 1] += ` ${piece}`;
    } else {
      opening += `${piece} `;
    }
  }
  return words;
}

/** Whether a displayed word contains something a listener would expect to hear. */
export const shouldBeSpoken = (word: Word) => HAS_CONTENT.test(word.text);

/** Reads punctuation as the way a phrase ends. */
export function endingOf(word: string): Ending {
  if (word.toLowerCase() in TITLES) return 'none';
  const marks = word.replace(CLOSING_MARKS, '').match(/[^\p{L}\p{N}]*$/u)![0];
  if (marks.includes('?')) return 'rising';
  if (/[.!…]/.test(marks)) return 'falling';
  if (/[,;:]/.test(marks) || ENDS_WITH_DASH.test(marks)) return 'continuing';
  return 'none';
}

/** What to send to the engine for a displayed word. */
const spokenForm = (word: string) => TITLES[word.toLowerCase()] ?? word.replace(new RegExp(DASH.source, 'g'), ',');

/**
 * Reads each displayed word. The line is read as a whole, because neighbours affect pronunciation: "the" differs in
 * "the apple" and "the car". The engine does not say which spoken words came from which displayed word, so each is also
 * read alone to count them.
 */
function readTogether(words: string[]): SpokenSyllable[][] {
  const alone = words.map(word => readEnglish(spokenForm(word)));
  const together = readEnglish(words.map(spokenForm).join(' '));
  const count = alone.reduce((sum, spoken) => sum + spoken.length, 0);
  if (together.length !== count) return alone.map(spoken => spoken.flat()); // cannot be matched up, so lose the context
  let next = 0;
  return alone.map(spoken => together.slice(next, (next += spoken.length)).flat());
}

/** Makes syllables with new IDs, starting from `number`. */
export const newSyllables = (spoken: readonly SpokenSyllable[], number: number): Syllable[] =>
  spoken.map(({ phones, stress }, i) => ({ id: `s${number + i}`, phones, stress, length: 1, silenceAfter: null, setByUser: [] }));

/** Reads a line from scratch. */
export function readLine(text: string, nextSyllableNumber: number): { words: Word[]; nextSyllableNumber: number } {
  const displayed = splitWords(text);
  const spoken = readTogether(displayed);
  let number = nextSyllableNumber;
  const words = displayed.map((word, i): Word => {
    const syllables = newSyllables(spoken[i], number);
    number += syllables.length;
    const ending = endingOf(word);
    const isLast = i === displayed.length - 1;
    return { text: word, ending: isLast && ending === 'none' ? 'falling' : ending, setByUser: [], syllables };
  });
  return { words, nextSyllableNumber: number };
}
