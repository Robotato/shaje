import { syllableText, type Stress } from '../engine/arpabet.ts';
import type { Ending } from '../engine/speech.ts';
import {
  addSyllable, removeSyllable, resetDelivery, setEnding, setLength, setStress, setSyllableSounds, setWordPronunciation, stressOnly,
} from '../project/edit-syllables.ts';
import { LENGTH_RANGE } from '../project/project-file.ts';
import type { NodeId } from '../project/project.ts';
import type { Syllable, Word } from '../project/utterance.ts';
import { useNode } from './app-context.ts';
import { Choice } from './Choice.tsx';
import { PronunciationField } from './PronunciationField.tsx';
import { findSelected, type Selected, type Selection } from './selection.ts';
import { Slider } from './Slider.tsx';
import { SoundList } from './SoundList.tsx';

const STRESS_NAMES: Record<Stress, string> = { 0: 'Weak', 2: 'Medium', 1: 'Strong' };
const STRESS_OPTIONS = ([0, 2, 1] as const).map(stress => [stress, STRESS_NAMES[stress]] as const); // weakest first
const ENDING_NAMES: Record<Ending, string> = { none: 'Runs on', continuing: 'Continues', falling: 'Falls', rising: 'Rises' };

interface SyllableEditorProps {
  id: NodeId;
  selection: Selection;
  onSelect(selection: Selection): void;
}

/** Everything about how the line is spoken that is not a curve: sounds, stress, length and phrase endings. */
export function SyllableEditor({ id, selection, onSelect }: SyllableEditorProps) {
  const { words } = useNode(id).node.source;
  const selected = findSelected(words, selection);
  if (!selected.wordHere) return null;
  return (
    <section className="syllable-editor" aria-labelledby="syllables-heading">
      <h2 id="syllables-heading">Syllables</h2>
      <div className="syllable-row">
        {words.map((word, wordIndex) => (
          <WordTiles
            key={wordIndex}
            word={word}
            selectedSyllable={wordIndex === selected.word ? selected.syllable : null}
            onSelect={syllable => onSelect({ word: wordIndex, syllable })}
          />
        ))}
      </div>
      <div className="syllable-panels">
        <SyllablePanel id={id} selected={selected} onSelect={onSelect} />
        <WordPanel id={id} selected={selected} />
      </div>
      <SoundList />
    </section>
  );
}

const soundsOf = (syllable: Syllable) => syllableText(syllable).replace(/\d/g, '');

/** One displayed word above a tile for each of its syllables. A thicker bar under a tile is a stronger stress. */
function WordTiles({ word, selectedSyllable, onSelect }: { word: Word; selectedSyllable: number | null; onSelect(syllable: number): void }) {
  const count = word.syllables.length;
  return (
    <div className="word-tiles" role="group" aria-label={word.text}>
      <span className="word-text" aria-hidden="true">
        {word.text}
        <EndingMark ending={word.ending} />
      </span>
      <div className="tiles">
        {word.syllables.map((syllable, i) => (
          <button
            key={syllable.id}
            type="button"
            className={`tile stress-${STRESS_NAMES[syllable.stress].toLowerCase()}`}
            aria-pressed={i === selectedSyllable}
            aria-label={`${word.text}, syllable ${i + 1} of ${count}, ${STRESS_NAMES[syllable.stress].toLowerCase()} stress`}
            onClick={() => onSelect(i)}
          >
            {soundsOf(syllable)}
          </button>
        ))}
        {count === 0 && (
          <button type="button" className="tile silent" aria-pressed={selectedSyllable !== null} aria-label={`${word.text}, not spoken`} onClick={() => onSelect(0)}>
            not spoken
          </button>
        )}
      </div>
    </div>
  );
}

const ENDING_ARROWS: Record<Exclude<Ending, 'none'>, string> = {
  continuing: 'M2 8h11M9 4l4 4-4 4',
  falling: 'M3 3l9 9M12 5v7H5',
  rising: 'M3 13l9-9M5 4h7v7',
};

/** An arrow showing where the melody goes at the end of a phrase. */
function EndingMark({ ending }: { ending: Ending }) {
  if (ending === 'none') return null;
  return (
    <svg className="ending-mark" viewBox="0 0 16 16">
      <path d={ENDING_ARROWS[ending]} />
    </svg>
  );
}

function SyllablePanel({ id, selected, onSelect }: { id: NodeId; selected: Selected; onSelect(selection: Selection): void }) {
  const { change, endGesture } = useNode(id);
  const { word, syllable, wordHere, syllableHere } = selected;
  const add = () => {
    change(node => addSyllable(node, word, syllableHere?.id ?? null));
    onSelect({ word, syllable: syllableHere ? syllable + 1 : 0 });
  };
  if (!syllableHere) {
    return (
      <section className="panel" aria-labelledby="syllable-heading">
        <h3 id="syllable-heading">“{wordHere!.text}” isn’t spoken</h3>
        <p>Type how to say it under “Whole word”, or add a syllable.</p>
        <div className="row">
          <button type="button" onClick={add}>Add syllable</button>
        </div>
      </section>
    );
  }
  const count = wordHere!.syllables.length;
  const { id: syllableId, stress, length } = syllableHere;
  return (
    <section className="panel" aria-labelledby="syllable-heading">
      <h3 id="syllable-heading">
        {count > 1 ? `Syllable ${syllable + 1} of “${wordHere!.text}”` : `The syllable in “${wordHere!.text}”`}
      </h3>
      <Choice label="Stress" options={STRESS_OPTIONS} value={stress} onChange={value => change(node => setStress(node, syllableId, value))} />
      <button type="button" className="align-start" onClick={() => change(node => stressOnly(node, syllableId))}>
        Stress only this
      </button>
      <Slider
        label="Length"
        value={length}
        range={LENGTH_RANGE}
        step={0.05}
        display={`${Math.round(length * 100)}%`}
        onChange={value => change(node => setLength(node, syllableId, value), `length ${syllableId}`)}
        onRelease={endGesture}
      />
      <PronunciationField
        key={syllableId}
        label="Sounds"
        value={soundsOf(syllableHere)}
        onApply={typed => change(node => setSyllableSounds(node, word, syllableId, typed))}
      />
      <div className="row">
        <button type="button" onClick={add}>Add after</button>
        <button
          type="button"
          onClick={() => {
            change(node => removeSyllable(node, word, syllableId));
            onSelect({ word, syllable: Math.max(0, syllable - 1) });
          }}
        >
          Remove
        </button>
        <button type="button" onClick={() => change(node => resetDelivery(node, syllableId))}>
          Reset length and curves
        </button>
      </div>
    </section>
  );
}

function WordPanel({ id, selected }: { id: NodeId; selected: Selected }) {
  const { node, change } = useNode(id);
  const { word } = selected;
  const { ending, syllables } = selected.wordHere!;
  // The engine always closes the last phrase, so running on is only a choice when something is spoken after this.
  const isLastSpoken = node.source.words.slice(word + 1).every(later => !later.syllables.length);
  const endings = (['none', 'continuing', 'falling', 'rising'] as const).filter(option => option !== 'none' || !isLastSpoken || ending === 'none');
  return (
    <section className="panel" aria-labelledby="word-heading">
      <h3 id="word-heading">Whole word</h3>
      <PronunciationField
        key={word}
        label="Pronunciation"
        value={syllables.map(syllableText).join(' ')}
        onApply={typed => change(current => setWordPronunciation(current, word, typed))}
      />
      <Choice
        label="Melody after this word"
        options={endings.map(option => [option, ENDING_NAMES[option]] as const)}
        value={ending}
        onChange={value => change(current => setEnding(current, word, value))}
      />
    </section>
  );
}
