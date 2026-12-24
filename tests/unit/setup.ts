// Loads the text engine once for each test file. In the browser it is fetched instead.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadTextEngineFromBytes } from '../../src/engine/text-engine.ts';

const wasmPath = createRequire(import.meta.url).resolve('klatt-lf-synth/klatt_lf_synth.wasm');
loadTextEngineFromBytes(await readFile(wasmPath));
