import { useState } from 'react';
import type { NodeId } from '../project/project.ts';
import { CurveWindow } from './CurveWindow.tsx';
import { LineEditor } from './LineEditor.tsx';
import { FIRST_SYLLABLE } from './selection.ts';
import { SyllableEditor } from './SyllableEditor.tsx';
import { VoicePanel } from './VoicePanel.tsx';

/** Everything about the open line. Give it the node's ID as its key, so each line starts with nothing left over. */
export function NodePane({ id }: { id: NodeId }) {
  const [selection, setSelection] = useState(FIRST_SYLLABLE);
  return (
    <main className="node-pane">
      <VoicePanel id={id} />
      <LineEditor id={id} />
      <SyllableEditor id={id} selection={selection} onSelect={setSelection} />
      <CurveWindow id={id} selection={selection} onSelect={setSelection} />
    </main>
  );
}
