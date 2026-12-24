import { describe, expect, test } from 'vitest';
// @ts-expect-error -- plain JavaScript without types
import * as Prototype from '../../line-reading/src/line.js';
import { syllableText } from '../../src/engine/arpabet.ts';
import { curvesToFrames, type SyllableCurves } from '../../src/engine/curves.ts';
import { renderLine } from '../../src/engine/performer.ts';
import { manualEdits } from '../../src/project/effects.ts';
import { projectFromJson, ProjectFileError, projectToJson } from '../../src/project/project-file.ts';
import { ProjectStore } from '../../src/project/project-store.ts';
import { changeNode, createNode, createProject, utteranceOf, type LineNode } from '../../src/project/project.ts';
import { splitWords } from '../../src/project/read-line.ts';
import { addCurve, curvesInOrder, speechOf, syllablesOf, type Syllable, type Word } from '../../src/project/utterance.ts';
import { firstDifference, performanceOf } from './helpers.ts';

const spoken = (text: string) =>
  createNode(text).source.words.map(word => `${word.text}[${word.syllables.map(syllableText).join(' ')}]${word.ending}`);

function renderNode(node: LineNode): Float32Array {
  const utterance = utteranceOf(node);
  return renderLine(performanceOf(speechOf(utterance)!, curvesInOrder(utterance)), node.voice);
}

const changeSyllables = (node: LineNode, change: (syllable: Syllable, index: number) => Syllable): LineNode => {
  let index = 0;
  const words = node.source.words.map((word): Word => ({ ...word, syllables: word.syllables.map(s => change(s, index++)) }));
  return { ...node, source: { ...node.source, words } };
};

describe('reading a line', () => {
  test('one displayed word can hold several spoken words', () => {
    expect(spoken('I have 42 cats.')).toEqual(['I[AY1]none', 'have[HH AX0 V]none', '42[F AO1 R T IY0 T UW1]none', 'cats.[K AE1 T S]falling']);
    expect(createNode('It costs $5.50 today.').source.words.map(word => word.syllables.length)).toEqual([1, 1, 7, 2]);
  });

  test('neighbours affect pronunciation', () => {
    expect(spoken('The apple')[0]).toBe('The[DH IY0]none');
    expect(spoken('The car')[0]).toBe('The[DH AX0]none');
  });

  test.each([
    ['Wait—what?', ['Wait—', 'what?']],
    ['Wait -- what?', ['Wait --', 'what?']],
    ['Pages 10–20 — all of them', ['Pages', '10–20 —', 'all', 'of', 'them']],
    ['... so', ['... so']],
    ['a well-known rock & roll', ['a', 'well-known', 'rock', '&', 'roll']],
    ['', []],
  ])('splits %j into words', (text, words) => {
    expect(splitWords(text)).toEqual(words);
  });

  test('titles do not end a phrase', () => {
    expect(spoken('Dr. Smith is here.')[0]).toBe('Dr.[D AA1 K T AXR0]none');
    expect(spoken('Mr. Jones')[0]).toContain(']none');
  });

  test('quotes do not hide punctuation', () => {
    expect(createNode('“Go!” she said, “now?”').source.words.map(word => word.ending)).toEqual(['falling', 'none', 'continuing', 'rising']);
  });

  test('text that cannot be spoken is kept without syllables', () => {
    const { words } = createNode('Hello 世界.').source;
    expect(words.map(word => [word.text, word.syllables.length])).toEqual([['Hello', 2], ['世界.', 0]]);
    expect(speechOf(utteranceOf(createNode('你好')))).toBeNull();
  });

  test('the ending of an unspoken word passes to the word before it', () => {
    const { times } = speechOf(utteranceOf(createNode('Are you 世界? Go home.')))!;
    expect(times[2].start - times[1].end).toBeGreaterThan(0.3);
  });

  test.each(['Well, hello there... are you ready?', 'I never said she stole my money.', 'Wait, what? No way! I see; go on.'])(
    'reads %j as the prototype did',
    text => {
      const marks: Record<string, string> = { '': 'none', ',': 'continuing', '.': 'falling', '?': 'rising' };
      const words = Prototype.wordsFromText(text);
      expect(createNode(text).source.words.map(word => [word.syllables.map(syllableText).join(' '), word.ending])).toEqual(
        words.map((word: { pause: string }) => [Prototype.wordPronunciation(word), marks[word.pause]]),
      );
    },
  );
});

describe('curves', () => {
  const drawn: SyllableCurves = { pitch: [[0, 0], [0.4, 3], [1, -1]] };
  const node = { ...createNode('Park the car in the yard.'), edits: { s3: drawn } }; // on "car"

  test('stay with their syllable when others are added, removed or stretched', () => {
    const { words } = node.source;
    const without = { ...node, source: { ...node.source, words: words.slice(1) } };
    const stretched = changeSyllables(node, (s, i) => (i === 0 ? { ...s, length: 2 } : s));
    for (const changed of [node, without, stretched]) {
      const utterance = utteranceOf(changed);
      const car = syllablesOf(utterance.words).findIndex(syllable => syllable.id === 's3');
      expect(curvesInOrder(utterance).map((curves, i) => (i === car ? curves : null)).filter(Boolean)).toEqual([drawn]);
      expect(curvesInOrder(utterance).filter(curves => curves.pitch)).toHaveLength(1);
    }
  });

  test('are kept but inactive while their syllable is missing', () => {
    const missing = { ...node, source: { ...node.source, words: node.source.words.filter(word => word.text !== 'car') } };
    expect(curvesInOrder(utteranceOf(missing)).some(curves => curves.pitch)).toBe(false);
    expect(missing.edits).toEqual({ s3: drawn });
  });

  test('survive shortening and lengthening exactly', () => {
    const framesAt = (length: number) => {
      const utterance = utteranceOf(changeSyllables(node, s => ({ ...s, length })));
      const speech = speechOf(utterance)!;
      return curvesToFrames(curvesInOrder(utterance), speech.times, speech.frames.length).pitch;
    };
    const before = framesAt(1);
    framesAt(0.5);
    expect(framesAt(1)).toEqual(before);
  });

  test('add to what is underneath', () => {
    const underneath = addCurve(utteranceOf({ ...node, edits: {} }), 's3', 'pitch', [[0, 4], [1, 4]]);
    const result = manualEdits.apply(underneath, node.edits);
    expect(result.curves.s3.pitch).toEqual([[0, 4], [0.4, 7], [1, 3]]);
  });

  test('applying an effect leaves the original Utterance unchanged', () => {
    const original = utteranceOf({ ...node, edits: {} });
    const copy = structuredClone(original);
    manualEdits.apply(original, node.edits);
    expect(original).toEqual(copy);
  });
});

describe('project files', () => {
  const edited = (): LineNode => ({
    ...changeSyllables(createNode('Are you ready? Go home.'), (s, i) => (i === 2 ? { ...s, stress: 2, setByUser: ['stress'], length: 1.7, silenceAfter: 120 } : s)),
    character: 'Guide',
    edits: { s2: { pitch: [[0, 0], [0.123456789, 2.5]], size: [[0.5, -0.2]] }, s99: { loudness: [[0, 3]] } },
  });

  test('saving and reloading gives an identical project and identical audio', () => {
    const project = changeNode(createProject(), 'n0001', edited);
    const reopened = projectFromJson(projectToJson(project));
    expect(reopened).toEqual({ project, warnings: [] });
    expect(firstDifference(renderNode(project.nodes.n0001), renderNode(reopened.project.nodes.n0001))).toBe(-1);
  });

  const damaged = (change: (file: any) => void) => {
    const file = JSON.parse(projectToJson(changeNode(createProject(), 'n0001', edited)));
    change(file);
    return () => projectFromJson(JSON.stringify(file));
  };

  test('a different engine version gives a warning', () => {
    expect(damaged(file => (file.engines['klatt-syn'] = '0.0.1'))().warnings[0]).toContain('klatt-syn 0.0.1');
  });

  test.each<[string, (file: any) => void, string]>([
    ['another format', file => (file.format = 'other'), 'isn’t a Shaje project'],
    ['a newer version', file => (file.formatVersion = 99), 'newer version'],
    ['a missing first line', file => (file.root = 'n0009'), 'n0009'],
    ['a broken link', file => (file.nodes.n0001.links = ['n0005']), 'n0005'],
    ['an unknown sound', file => (file.nodes.n0001.source.words[0].syllables[0].phones = 'QQ'), '“QQ”'],
    ['an impossible length', file => (file.nodes.n0001.source.words[0].syllables[0].length = -1), 'length'],
    ['a repeated ID', file => (file.nodes.n0001.source.words[0].syllables[0].id = 's2'), 'same ID'],
    ['points out of order', file => (file.nodes.n0001.edits.s2.pitch = [[1, 0], [0, 0]]), 'out of order'],
    ['a pitch that is not a number', file => (file.nodes.n0001.voice.pitch = null), 'pitch'],
  ])('refuses %s', (_, change, message) => {
    expect(damaged(change)).toThrow(ProjectFileError);
    expect(damaged(change)).toThrow(message);
  });

  test('refuses a file that is not JSON', () => {
    expect(() => projectFromJson('RIFF....')).toThrow(ProjectFileError);
  });
});

describe('undo', () => {
  const setPitch = (pitch: number) => (project: ReturnType<typeof createProject>) =>
    changeNode(project, 'n0001', node => ({ ...node, voice: { ...node.voice, pitch } }));
  const pitchOf = (store: ProjectStore) => store.get().nodes.n0001.voice.pitch;

  test('one drag is one step', () => {
    const store = new ProjectStore(createProject());
    store.change(setPitch(180), 'pitch');
    store.change(setPitch(190), 'pitch');
    store.endGesture();
    store.change(setPitch(200), 'pitch');
    store.undo();
    expect(pitchOf(store)).toBe(190);
    store.undo();
    expect(pitchOf(store)).toBe(175);
    expect(store.canUndo()).toBe(false);
  });

  test('redo restores what undo took back, until something new is changed', () => {
    const store = new ProjectStore(createProject());
    store.change(setPitch(180));
    store.change(setPitch(190));
    store.undo();
    store.undo();
    store.redo();
    expect(pitchOf(store)).toBe(180);
    store.redo();
    expect(pitchOf(store)).toBe(190);
    expect(store.canRedo()).toBe(false);
    store.undo();
    store.change(setPitch(200));
    expect(store.canRedo()).toBe(false);
    store.undo();
    expect(pitchOf(store)).toBe(180);
  });

  test('never reuses a syllable ID', () => {
    const store = new ProjectStore(createProject());
    store.change(project =>
      changeNode(project, 'n0001', node => ({ ...node, source: { ...node.source, nextSyllableNumber: node.source.nextSyllableNumber + 3 } })),
    );
    const reached = store.get().nodes.n0001.source.nextSyllableNumber;
    store.undo();
    expect(store.get().nodes.n0001.source.nextSyllableNumber).toBe(reached);
  });
});
