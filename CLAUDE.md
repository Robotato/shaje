# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

Shaje is a browser-based text-to-speech performance editor for game dialogue. It is built in stages; the ledger says how far it has got. `line-reading/` holds two earlier prototypes, kept for reference.

- `docs/design/design-brief.md` is the specification. Read the relevant section before designing or building anything. Items marked **[Proposed]** are not approved.
- `docs/implementation/ledger.md` tracks progress and technical choices. `docs/implementation/stage-1-plan.md` is the current plan. Add files to `docs/design/` or `docs/implementation/` as needed.
- The brief's "Checks that matter most" lists the behavior to test for.

## Working agreements

- **Ask the owner before making a design decision**: anything that changes what users see, hear or save. Record the answer in the brief. Purely technical choices are yours; record them in the ledger.
- Keep the ledger current in the same commit as the work it describes.
- Push directly to `main` and keep it up to date.
- Leave `line-reading/` as it is. It needs no upkeep or tests.

## Commands

```
npm ci                      # also patches klatt-syn
npm run dev
npm test                    # unit tests, in Node
npx vitest run -t 'undo'    # unit tests whose name matches
npm run test:browser        # builds the site, then tests it in Chromium at desktop and phone size
npx playwright test -g 'pad' --project phone
npm run build               # type-checks, then builds to dist/
```

Every push runs both test suites. A push to `main` then publishes to GitHub Pages.

## Architecture

```
src/engine/    text and ARPAbet to sound     uses nothing else in src/
src/project/   the data model, files, undo   uses engine
src/audio/     worker, AudioWorklet, player  uses engine, project
src/ui/        React components, theme.css   uses everything
```

How a line becomes sound:

```
LineNode → utteranceOf → speechOf → frames ─────────────→ Performer → speakers or WAV
           (effects,     (engine's       └ consonant noise ┘
            curves)       reading, then    (in a worker)
                          lengths and
                          silences)
```

- **`Performer`** performs one pass of a line: voice, noise, filter, limiter. The AudioWorklet and WAV export both use it, so playback and files hold the same samples. A browser test checks this.
- **What an edit costs.** Voice settings and curves are heard immediately. Anything that changes the syllables, lengths, silences or speed goes back through `speechOf` and the noise worker. `Player.prepare` tells the two apart by comparing object identity, so never modify a node or its words in place.
- **`Utterance`** is what effects receive and return. Curves are keyed by syllable ID, and offsets add up. Limits are applied only in `frameParameters`.
- **`Project`** in memory and on disk have the same shape. `project-file.ts` checks every field on opening, so a new field must be added there too.
- **Editing rules live in `src/project/edit-*.ts`**, as plain functions that take a line or its curves and return new ones. Components only call them.
- **A drag is a gesture:** pass `change` a gesture name, then call `endGesture`, or `cancelGesture` to leave no trace. `use-curve-gestures.ts` decides which touches edit and which move the view.
- **`setByUser`** separates the user's choices from the engine's reading. Set it whenever the user changes stress, pronunciation or an ending.
- Only `text-engine.ts` talks to klatt-lf-synth, and the AudioWorklet must never import it, because it needs WebAssembly.

## Constraints

- **Every render must be sample-identical for the same node.** Make a new `Performer` for every pass, including each pass of a loop. The synth keeps random, filter and timing state from what it last played.
- **These change how every saved line sounds,** so do not alter them without asking: `seeded-random.ts`, `output-stage.ts`, `frameParameters`, `CONSONANT_SEED`, and the versions of `klatt-lf-synth` and `klatt-syn`.
- **`klatt-syn` is patched** (`patches/`) to take a `random` function. `createVoice` throws if the patch is missing. Upgrading the package means redoing the patch.
- **Check ARPAbet with `parsePronunciation`** before it reaches the engine, which reads unknown sounds aloud as letters.
- **ARPAbet loses word boundaries,** so syllables are matched to words by count. `compileArpabet` throws if the count changes.
- **Keep `landmarks` when changing a plan.** The engine rejects a plan without it.
- **Size and weight ranges, and the 0.18 fullness margin, were chosen by ear.** Do not present them as measured values.
- `public/THIRD_PARTY_LICENSES.md` is published with the site. Add to it when adding a dependency that ships.
