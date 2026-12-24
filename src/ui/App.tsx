import { useCallback, useEffect, useRef, useState } from 'react';
import { createProject } from '../project/project.ts';
import { projectFromJson, ProjectFileError, projectToJson } from '../project/project-file.ts';
import { usePlayerStatus, useProject, useServices } from './app-context.ts';
import { fileNameFrom, pickFile, saveProjectFile } from './files.ts';
import { LineEditor } from './LineEditor.tsx';
import { VoicePanel } from './VoicePanel.tsx';

export function App({ firstNotice }: { firstNotice: string | null }) {
  const [notice, setNotice] = useState(firstNotice);
  const { player } = useServices();
  const project = useProject();
  const openNode = project.root; // the timeline will choose this in stage 4

  useEffect(() => player.setLine(openNode, project.nodes[openNode]), [player, openNode, project]);

  return (
    <div className="app">
      <div className="bars">
        <FileBar showNotice={setNotice} />
        <PlaybackBar />
      </div>
      {notice && (
        <div className="notice" role="alert">
          <p>{notice}</p>
          <button type="button" onClick={() => setNotice(null)}>
            Close
          </button>
        </div>
      )}
      <main className="node-pane">
        <VoicePanel id={openNode} />
        <LineEditor id={openNode} />
      </main>
      <footer>
        Speech by <a href="https://github.com/chdh/klatt-syn">klatt-syn</a> and{' '}
        <a href="https://github.com/KasumiKitsune/klatt-lf-synth">klatt-lf-synth</a>. <a href="THIRD_PARTY_LICENSES.md">Licenses</a>
      </footer>
    </div>
  );
}

function FileBar({ showNotice }: { showNotice(notice: string | null): void }) {
  const { store } = useServices();
  const project = useProject();
  const file = useRef<FileSystemFileHandle | null>(null);
  /** The project as it is on disk, to tell whether opening another would lose anything. */
  const saved = useRef(project);

  const mayReplace = () => store.get() === saved.current || confirm('Replace the open project? Changes you haven’t saved to a file will be lost.');

  const startNew = () => {
    if (!mayReplace()) return;
    store.open(createProject());
    file.current = null;
    saved.current = store.get();
    showNotice(null);
  };

  const open = async () => {
    try {
      const picked = await pickFile();
      if (!picked) return;
      const { project: opened, warnings } = projectFromJson(picked.text); // checked before replacing anything
      if (!mayReplace()) return;
      store.open(opened);
      file.current = picked.handle;
      saved.current = opened;
      showNotice(warnings.join(' ') || null);
    } catch (error) {
      if (!(error instanceof ProjectFileError)) console.error(error);
      showNotice(error instanceof ProjectFileError ? `The file didn’t open. ${error.message}` : 'The file couldn’t be read.');
    }
  };

  const save = useCallback(async () => {
    const current = store.get();
    try {
      const name = `${fileNameFrom(current.nodes[current.root].source.text, 'project')}.shaje.json`;
      const result = await saveProjectFile(projectToJson(current), name, file.current);
      if (result === 'cancelled') return;
      file.current = result.handle;
      saved.current = current;
    } catch (error) {
      console.error(error);
      showNotice('The file couldn’t be saved. Try saving it somewhere else.');
      file.current = null; // so the next try asks where to save
    }
  }, [store, showNotice]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const isTyping = event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && event.target.type === 'text');
      if (event.key === 's') {
        event.preventDefault();
        void save();
      } else if (!isTyping && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      } else if (!isTyping && event.key === 'y') {
        event.preventDefault();
        store.redo();
      }
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, [save, store]);

  return (
    <div className="top-bar">
      <h1>Shaje</h1>
      <button type="button" onClick={startNew}>New</button>
      <button type="button" onClick={open}>Open</button>
      <button type="button" onClick={save}>Save</button>
      <button type="button" className="icon" aria-label="Undo" title="Undo" onClick={store.undo} disabled={!store.canUndo()}>
        <TurnBackArrow />
      </button>
      <button type="button" className="icon" aria-label="Redo" title="Redo" onClick={store.redo} disabled={!store.canRedo()}>
        <TurnBackArrow isMirrored />
      </button>
    </div>
  );
}

/** The usual undo arrow, or mirrored for redo. */
function TurnBackArrow({ isMirrored = false }: { isMirrored?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" transform={isMirrored ? 'scale(-1 1)' : undefined}>
      <path d="M9 4 4 9l5 5M4 9h10a5.5 5.5 0 0 1 0 11h-4" />
    </svg>
  );
}

function PlaybackBar() {
  const { player } = useServices();
  const { isPlaying, isPreparing, canPlay, problem } = usePlayerStatus();
  const [loop, setLoop] = useState(false);
  useEffect(() => player.setLoop(loop), [player, loop]);
  return (
    <div className="playback-bar">
      <button type="button" className="primary play" disabled={!canPlay} onClick={() => (isPlaying ? player.stop() : void player.play())}>
        {isPlaying ? 'Stop' : 'Play'}
      </button>
      <label className="loop">
        <input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)} />
        Loop
      </label>
      <span className={problem ? 'warning' : 'soft playback-note'} role="status">
        {problem ?? (isPreparing ? 'Preparing…' : canPlay ? '' : 'Nothing to say yet')}
      </span>
    </div>
  );
}
