import { useId, useState } from 'react';
import { PronunciationError } from '../engine/arpabet.ts';
import { UnappliedMark } from './UnappliedMark.tsx';

interface PronunciationFieldProps {
  label: string;
  /** The pronunciation in use. */
  value: string;
  /** Throws a PronunciationError if it cannot be spoken, which is shown to the user. */
  onApply(typed: string): void;
}

/** A box for typing ARPAbet. Give it a key, so that a draft for one syllable is not offered to another. */
export function PronunciationField({ label, value, onApply }: PronunciationFieldProps) {
  const id = useId();
  // As with the line's text, a draft is dropped if what it was based on changes.
  const [draft, setDraft] = useState({ typed: value, basis: value });
  const [problem, setProblem] = useState<string | null>(null);
  const isCurrent = draft.basis === value;
  const typed = isCurrent ? draft.typed : value;
  const isUnapplied = typed.trim() !== value;
  const shownProblem = isCurrent && isUnapplied ? problem : null;

  const apply = () => {
    if (!isUnapplied) return;
    try {
      onApply(typed);
      setProblem(null);
      setDraft({ typed: value, basis: value }); // if the result is the same as before, show that
    } catch (error) {
      if (!(error instanceof PronunciationError)) throw error;
      setProblem(error.message);
    }
  };

  return (
    <form
      className="field"
      onSubmit={event => {
        event.preventDefault();
        apply();
      }}
    >
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {isUnapplied && <UnappliedMark />}
      </div>
      <div className="field-with-button">
        <input
          id={id}
          type="text"
          className="sounds"
          value={typed}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={shownProblem !== null}
          aria-describedby={shownProblem === null ? undefined : `${id}-problem`}
          onChange={event => {
            setDraft({ typed: event.target.value, basis: value });
            setProblem(null);
          }}
        />
        <button type="submit" disabled={!isUnapplied}>
          Apply
        </button>
      </div>
      {shownProblem !== null && (
        <p className="warning" role="alert" id={`${id}-problem`}>
          {shownProblem}
        </p>
      )}
    </form>
  );
}
