# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

Shaje is a planned browser-based text-to-speech performance editor for game dialogue. **Shaje itself has not been started.** The only code is `line-reading/`, the working prototype it will be built from.

- `docs/design/design-brief.md` is the specification. Read the relevant section before designing or building anything. Items marked **[Proposed]** are not approved.
- `docs/implementation/ledger.md` tracks progress and technical choices. `docs/implementation/stage-1-plan.md` is the current plan. Add files to `docs/design/` or `docs/implementation/` as needed.
- The brief's "Build order" has five stages, each usable before the next begins. "Checks that matter most" lists the behavior to test for.
- `line-reading/README.md` explains how text becomes sound and lists known traps.

## Working agreements

- **Ask the owner before making a design decision**: anything that changes what users see, hear or save. Record the answer in the brief. Purely technical choices are yours; record them in the ledger.
- Keep the ledger current in the same commit as the work it describes.
- Push directly to `main` and keep it up to date.
- Shaje goes at the repository root, in TypeScript and React. Leave `line-reading/` as a reference.

## Commands

Run from `line-reading/`. There is no linter, dev server or watch mode.

```
npm ci
npm test
node --test --test-name-pattern='length stretches' tests/line.test.mjs   # one test, by name
npm run build        # writes dist/*.html (gitignored); open them directly in a browser
npm run calibrate    # overwrites data/loudness.json; run after changing openPhaseRatio, tiltDb or formant scaling in src/voice.js
npm run tracks       # overwrites data/preset-tracks.json
```

`npm run calibrate` changes some values by about 0.1 dB on every run, because it uses an unseeded `Generator`. A diff that small is not a real change.

The two pages are prototypes kept for reference. They need no test coverage; their value is the sharp edges they exposed.

## Architecture

Two synths share the work:

- **klatt-lf-synth** turns text or ARPAbet into a *plan*: a timeline of pitch, voicing and mouth shapes (`knots`), consonants and stop closures. It also renders consonant noise, ahead of time.
- **klatt-syn** (`Generator`) performs the voiced part live, one 10 ms frame at a time.

The path through the code, for Line Reading:

```
wordsFromText → composeLine → stretchLine → framesOf + handleCurves → frameParams → Generator
                                         └→ renderNoise (slow) → readNoise / readGate, mixed in per sample
```

What to redo after an edit depends on where it enters that path:

| Edit | Restart from |
|---|---|
| Stress, pronunciation, pauses, speed | `composeLine` (shifts rhythm and melody of the whole line) |
| Length | `stretchLine` |
| Syllable pitch, loudness, weight | `handleCurves` only |
| Voice size, weight, pitch, melody | Nothing; read live for each frame |

Engine logic is split between `src/` and the pages:

- `src/voice.js` is the base layer, used by both pages. `src/line.js` adds words, syllables and handles on top.
- The inline script in `pages/line-reading.html` holds state, undo and playback, **and also sound-affecting code**: `paramsAt` (applies melody, combines handles with voice settings), `loudnessDb`, `noiseAt` and `connectOutput` (5 kHz low-pass on the voice only, then a limiter). Reusing `src/` alone will not reproduce the page's sound. `loudnessDb` and `connectOutput` are duplicated in `pages/size-and-weight.html`.
- Live playback and WAV rendering are separate loops that must stay in step, so files match what is heard.
- `scripts/build.mjs` bundles each entry point as a global (`LineVoice`, `LiveVoice`) and fills the `/*BUNDLE*/`, `/*LOUDNESS*/` and `/*TRACKS*/` placeholders in the pages.

## Constraints

- **Every render must be sample-identical for the same node.** Create voices with `createVoice(nodeId, sampleRate)`, never `new Generator(...)`, and make a new one at the start of each render, including each pass of a loop. A `Generator` keeps random, filter and timing state from what it last played. Consonant noise is already repeatable (`seed: 1`); keep that seed.
- **`klatt-syn` is patched** (`patches/`, applied by `patch-package` after install) to take a `random` function. `createVoice` throws if the patch is missing. Upgrading the package means redoing the patch.
- **Changing `src/random.js` changes how every saved line sounds.**
- **Sample-identical holds at one sample rate.** A different rate draws a different number of random values per second, so 48 kHz playback and a 44.1 kHz export will not match sample for sample.
- **Do not upgrade `klatt-lf-synth` or `klatt-syn` casually.** They are pinned because a new version can change how every saved line sounds.
- **Validate ARPAbet with `syllablesFromPronunciation`** before it reaches the engine, which reads unknown sounds aloud as letters.
- **Syllables are matched to words by count**, since ARPAbet input loses word boundaries. `composeLine` throws if the count changes.
- **Keep `landmarks` when transforming a plan.** `synthesizeFromPlan` rejects a plan without it.
- **Size and weight ranges, and the 0.18 fullness margin, are hand-picked guesses.** Do not present them as measured values.
- Keep `THIRD_PARTY_LICENSES.md` with anything distributed.
