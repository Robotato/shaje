import { describe, expect, test } from 'vitest';
import { PronunciationError, syllableText } from '../../src/engine/arpabet.ts';
import {
  addSyllable, removeSyllable, resetDelivery, setEnding, setLength, setStress, setSyllableSounds, setWordPronunciation, stressOnly,
} from '../../src/project/edit-syllables.ts';
import { createNode, utteranceOf, type LineNode } from '../../src/project/project.ts';
import { speechOf, syllablesOf } from '../../src/project/utterance.ts';

const MONEY = 2;
/** "She stole money now.", with every kind of edit on "money", which is s3 and s4. */
function edited(): LineNode {
  const node = createNode('She stole money now.');
  const words = node.source.words.map((word, i) =>
    i === MONEY ? { ...word, syllables: word.syllables.map((s, j) => ({ ...s, length: 1.5 + j, silenceAfter: 100 * (j + 1) })) } : word,
  );
  return { ...node, source: { ...node.source, words }, edits: { s1: { pitch: [[0, 1]] }, s3: { pitch: [[0, 2]] }, s4: { size: [[0, 0.2]] } } };
}
const soundsOf = (node: LineNode) => node.source.words.map(word => word.syllables.map(syllableText).join(' '));
const money = (node: LineNode) => node.source.words[MONEY];

test('the example is laid out as these tests expect', () => {
  expect(soundsOf(edited())).toEqual(['SH IY0', 'S T OW1 L', 'M AH1 N IY0', 'N AW1']);
  expect(money(edited()).syllables.map(s => s.id)).toEqual(['s3', 's4']);
});

describe('retyping a word', () => {
  test('with as many syllables keeps lengths, silences and curves, and takes the typed stress', () => {
    const before = setStress(edited(), 's4', 2);
    const after = setWordPronunciation(before, MONEY, 'w ao1 l ax0 t');
    expect(soundsOf(after)[MONEY]).toBe('W AO1 L AX0 T');
    expect(money(after).syllables.map(s => [s.id, s.length, s.silenceAfter, s.setByUser])).toEqual([['s3', 1.5, 100, []], ['s4', 2.5, 200, []]]);
    expect(after.edits).toEqual(before.edits);
    expect(money(after).setByUser).toEqual(['pronunciation']);
  });

  test('with more or fewer starts fresh, but keeps the silence after the word', () => {
    const after = setWordPronunciation(edited(), MONEY, 'K AE1 SH');
    expect(money(after).syllables).toEqual([{ id: 's6', phones: 'K AE SH', stress: 1, length: 1, silenceAfter: 200, setByUser: [] }]);
    expect(after.source.nextSyllableNumber).toBe(7);
    expect(Object.keys(after.edits)).toEqual(['s1']);
  });

  test('refuses what the engine cannot say, naming the sound', () => {
    expect(() => setWordPronunciation(edited(), MONEY, 'M QQ1 N')).toThrow(/QQ1/);
    expect(() => setWordPronunciation(edited(), MONEY, '')).toThrow(PronunciationError);
  });

  test('gives sounds to a word that had none', () => {
    const node = createNode('Hello 世界.');
    const after = setWordPronunciation(node, 1, 'SH IH0 JH Y EH1');
    expect(soundsOf(after)[1]).toBe('SH IH0 JH Y EH1');
    expect(speechOf(utteranceOf(after))!.times).toHaveLength(4);
  });
});

describe('changing one syllable', () => {
  test('changes its sounds, and its stress only if typed', () => {
    const after = setSyllableSounds(edited(), MONEY, 's3', 'b ah');
    expect(soundsOf(after)[MONEY]).toBe('B AH1 N IY0');
    expect(money(after).syllables[0].setByUser).toEqual([]);
    const stressed = setSyllableSounds(edited(), MONEY, 's4', 'N OW2');
    expect(money(stressed).syllables[1]).toMatchObject({ phones: 'N OW', stress: 2, setByUser: ['stress'], length: 2.5 });
  });

  test('refuses two vowels, none, or an unknown sound', () => {
    expect(() => setSyllableSounds(edited(), MONEY, 's3', 'M AH N IY')).toThrow(/only one vowel/);
    expect(() => setSyllableSounds(edited(), MONEY, 's3', 'M N')).toThrow(/at least one vowel/);
    expect(() => setSyllableSounds(edited(), MONEY, 's3', 'M AH XX')).toThrow(/XX/);
  });

  test('sets stress, length and ending, and marks what the user chose', () => {
    const after = setEnding(setLength(setStress(edited(), 's3', 0), 's3', 0.7), MONEY, 'rising');
    expect(money(after)).toMatchObject({ ending: 'rising', setByUser: ['ending'] });
    expect(money(after).syllables[0]).toMatchObject({ stress: 0, length: 0.7, setByUser: ['stress'] });
  });

  test('"stress only this" weakens every other syllable', () => {
    const all = syllablesOf(stressOnly(edited(), 's2').source.words);
    expect(all.map(s => s.stress)).toEqual([0, 1, 0, 0, 0]);
    expect(all.every(s => s.setByUser.includes('stress'))).toBe(true);
  });

  test('reset clears length and curves only', () => {
    const after = resetDelivery(setStress(edited(), 's3', 2), 's3');
    expect(money(after).syllables[0]).toMatchObject({ length: 1, silenceAfter: 100, stress: 2 });
    expect(Object.keys(after.edits)).toEqual(['s1', 's4']);
  });
});

describe('adding and removing', () => {
  test('an added syllable goes before the silence after a word', () => {
    const after = addSyllable(edited(), MONEY, 's4');
    expect(money(after).syllables.map(s => [s.id, s.silenceAfter])).toEqual([['s3', 100], ['s4', null], ['s6', 200]]);
    expect(speechOf(utteranceOf(after))!.times).toHaveLength(6);
  });

  test('a word without syllables can be given one', () => {
    const after = addSyllable(createNode('Hello 世界.'), 1, null);
    expect(soundsOf(after)[1]).toBe('AH0');
  });

  test('removing a syllable passes its silence back, unless the one before has its own', () => {
    expect(money(removeSyllable(edited(), MONEY, 's4')).syllables.map(s => s.silenceAfter)).toEqual([100]);
    const emptied = removeSyllable(removeSyllable(edited(), MONEY, 's3'), MONEY, 's4');
    expect(money(emptied).syllables).toEqual([]);
    expect(emptied.source.words[1].syllables[0].silenceAfter).toBe(100);
    expect(Object.keys(emptied.edits)).toEqual(['s1']);
  });
});
