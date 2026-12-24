import { useId, useState } from 'react';
import { encodeWav } from '../engine/wav.ts';
import { readLine, shouldBeSpoken } from '../project/read-line.ts';
import type { NodeId } from '../project/project.ts';
import { useNode, usePlayerStatus, useServices } from './app-context.ts';
import { download, fileNameFrom } from './files.ts';
import { UnappliedMark } from './UnappliedMark.tsx';

/** The text of the line and who says it. */
export function LineEditor({ id }: { id: NodeId }) {
  const { player } = useServices();
  const { canPlay } = usePlayerStatus();
  const { node, change, endGesture } = useNode(id);
  const { source } = node;
  // What has been typed but not applied yet, and the text it was based on. If that text changes, such as by undo, the
  // draft is out of date and is dropped.
  const [draft, setDraft] = useState({ typed: source.text, basis: source.text });
  const typed = draft.basis === source.text ? draft.typed : source.text;
  const text = typed.trim().replace(/\s+/g, ' ');
  const isUnapplied = text !== source.text;
  const [isRendering, setIsRendering] = useState(false);
  const textId = useId();

  const applyText = () => {
    if (!isUnapplied) return;
    change(current => ({ ...current, source: { text, ...readLine(text, current.source.nextSyllableNumber) } }));
    setDraft({ typed: text, basis: text });
  };

  const downloadWav = async () => {
    setIsRendering(true);
    try {
      const samples = await player.render();
      if (samples) download(new Blob([encodeWav(samples)], { type: 'audio/wav' }), `${fileNameFrom(source.text, 'line')}.wav`);
    } finally {
      setIsRendering(false);
    }
  };

  const unspoken = source.words.filter(word => !word.syllables.length && shouldBeSpoken(word)).map(word => word.text);
  return (
    <section className="line-editor" aria-labelledby="line-heading">
      <h2 id="line-heading">Line</h2>
      <div className="field">
        <div className="field-head">
          <label htmlFor={textId}>Text</label>
          {isUnapplied && <UnappliedMark />}
        </div>
        <textarea
          id={textId}
          rows={2}
          value={typed}
          onChange={event => setDraft({ typed: event.target.value, basis: source.text })}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault(); // a line of dialogue has no line breaks
            applyText();
          }}
        />
      </div>
      <div className="row">
        <button type="button" disabled={!isUnapplied} onClick={applyText}>
          Update line
        </button>
        <button type="button" disabled={!canPlay || isRendering} onClick={downloadWav}>
          Download WAV
        </button>
      </div>
      {unspoken.length > 0 && <p className="warning">Shown but not spoken: {unspoken.join(' ')}</p>}
      <label className="character">
        Character (optional)
        <input
          type="text"
          value={node.character}
          onChange={event => change(current => ({ ...current, character: event.target.value }), 'character')}
          onBlur={endGesture}
        />
      </label>
    </section>
  );
}
