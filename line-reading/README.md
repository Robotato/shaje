# Line Reading

A voice line editor for a retro robot voice. Type a line, then adjust each syllable's stress, length, pitch, loudness and weight while it plays. A second page, Size and Weight, is a simpler toy built on the same engine.

## Run it

```
npm install
npm test
npm run build
```

Then open `dist/line-reading.html` or `dist/size-and-weight.html` in a browser. Each is one self-contained file, with no server needed.

## How a line becomes sound

1. **Text to words** (`wordsFromText`): klatt-lf-synth guesses pronunciation and stress, in ARPAbet.
2. **Words to plan** (`composeLine`): the edited ARPAbet goes back through klatt-lf-synth, which returns a timeline of pitch, voicing, mouth shapes and consonants, plus the time of each syllable.
3. **Length** (`stretchLine`): warps that timeline. Pops keep their own duration.
4. **Consonant noise** (`renderNoise`): renders the plan with and without consonants and subtracts, leaving only hisses and pops. Done at three sizes and blended live. This is the slow step.
5. **Live voice** (`frameParams`): klatt-syn performs the voiced part in 10 ms frames, applying the sliders and the per-syllable curves (`handleCurves`).

Pitch, loudness, weight, size and melody only affect step 5, so they change live. Length restarts from step 3. Stress, pronunciation, pauses and speed restart from step 2, and changing them shifts the rhythm and melody of the whole line.

## Files

| Path | What it holds |
|---|---|
| `src/voice.js` | Synth settings, noise rendering, and single-phrase support for Size and Weight |
| `src/line.js` | Words, syllables, length, and per-syllable curves for Line Reading |
| `src/random.js` | Repeatable random numbers, seeded from a node ID |
| `src/wav.js` | WAV and zip writers |
| `pages/*.html` | Interface, playback and WAV rendering. Placeholders are filled by the build |
| `patches/` | Our change to klatt-syn, applied by `npm install` |
| `data/loudness.json` | Volume correction by weight and size. Rebuild with `npm run calibrate` |
| `data/preset-tracks.json` | Built-in phrases for Size and Weight. Rebuild with `npm run tracks` |

## Things that will catch you out

- **Unknown sounds are read aloud as letters.** klatt-lf-synth treats invalid ARPAbet as text to spell, so always check pronunciations with `syllablesFromPronunciation` first.
- **ARPAbet loses word boundaries.** The page keeps its own list of words and matches syllables by count. `composeLine` throws if the count changes.
- **Plans must stay complete.** `synthesizeFromPlan` rejects a plan whose `landmarks` is missing.
- **Engine versions are pinned.** A new version can change how every saved line sounds.
- **klatt-syn is patched** to accept a `random` function in place of `Math.random`. Use `createVoice(nodeId, sampleRate)` for repeatable sound, and make a new voice for every render. The two pages still use a plain `Generator`, so they vary slightly each time.
- **Rendering blocks the page.** Step 4 runs on the main thread, about half a second for a short line. A Web Worker would fix that.
- **Playback uses ScriptProcessorNode,** which is deprecated. It keeps everything in one file; an AudioWorklet is the modern replacement.
- **Inside a claude.ai artifact,** `.wav` downloads are not allowed, so the page saves a zip through `claude.use('downloads')`. Elsewhere it saves the `.wav` directly.

## Values that are guesses

The ranges of size and weight, and the 0.18 margin between full, overfull and underfull, were chosen by hand and have not been checked against real voices.

## Licenses

The bundled synths are MIT licensed. See `THIRD_PARTY_LICENSES.md`. This project has no license of its own yet.
