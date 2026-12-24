// Builds each page into one self-contained HTML file in dist/.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async path => (await readFile(new URL(path, root), 'utf8')).trim();
const PAGES = [
  { page: 'line-reading', entry: 'src/line.js', globalName: 'LineVoice' },
  { page: 'size-and-weight', entry: 'src/voice.js', globalName: 'LiveVoice' },
];

await mkdir(new URL('dist/', root), { recursive: true });
for (const { page, entry, globalName } of PAGES) {
  const bundle = await build({ entryPoints: [new URL(entry, root).pathname], bundle: true, minify: true, format: 'iife', globalName, platform: 'browser', write: false, logLevel: 'error' });
  const inserts = { '/*BUNDLE*/': bundle.outputFiles[0].text.trim(), '/*LOUDNESS*/': await read('data/loudness.json'), '/*TRACKS*/': await read('data/preset-tracks.json') };
  let html = await read(`pages/${page}.html`);
  for (const [placeholder, value] of Object.entries(inserts)) html = html.replace(placeholder, () => value);
  await writeFile(new URL(`dist/${page}.html`, root), html + '\n');
  console.log(`dist/${page}.html  ${(html.length / 1e6).toFixed(1)} MB`);
}
