import wasmUrl from 'klatt-lf-synth/klatt_lf_synth.wasm?url';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Player } from '../audio/player.ts';
import { loadTextEngine } from '../engine/text-engine.ts';
import { loadAutosave, startAutosave } from '../project/autosave.ts';
import { ProjectStore } from '../project/project-store.ts';
import { createProject } from '../project/project.ts';
import { App } from './App.tsx';
import { ServicesContext } from './app-context.ts';
import './theme.css';
import './layout.css';

const root = createRoot(document.getElementById('app')!);

async function start() {
  root.render(<p style={{ padding: '1.25rem' }}>Loading the voice…</p>);
  const [autosave] = await Promise.all([loadAutosave(), loadTextEngine(wasmUrl)]);
  const store = new ProjectStore(autosave?.project ?? createProject());
  const player = new Player();
  startAutosave(store, () => alert('This browser isn’t letting Shaje save as you work. Use Save to keep your project.'));
  root.render(
    <StrictMode>
      <ServicesContext value={{ store, player }}>
        <App firstNotice={autosave?.warnings.join(' ') || null} />
      </ServicesContext>
    </StrictMode>,
  );
}

start().catch(error => {
  console.error(error);
  root.render(<p style={{ padding: '1.25rem' }}>Shaje couldn’t start in this browser. Try updating it, or use another one.</p>);
});
