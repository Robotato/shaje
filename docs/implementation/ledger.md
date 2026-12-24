# Implementation ledger

Where the build stands, and the technical choices made along the way. What Shaje should do is in the [design brief](../design/design-brief.md).

## Status

| Stage | Status |
|---|---|
| 1. One node | Design questions open: [stage-1-questions.md](../design/stage-1-questions.md) |
| 2. Effects | Not started |
| 3. Profiles | Not started |
| 4. The graph | Not started |
| 5. Export | Not started |

Done before stage 1: voices are repeatable, seeded from the node ID (`createVoice` in `line-reading/src/voice.js`).

## Technical choices

| Choice | Why |
|---|---|
| The app lives at the repository root. Engine code and its tests are copied there in stage 1, and `line-reading/` stays as a reference. | Agreed with the owner |
| TypeScript | Types document the Utterance and the save format for the next person, and catch mistakes when either changes |
| React for the interface | The most widely known option, so the easiest to fork. The interface has too much linked state for hand-written page updates |
| The engine never imports React or touches the page | It can run in a worker and in tests, and the interface can be replaced without changing any sound |
| Vite to build, Vitest and Playwright to test | The usual companions to the above. Playwright covers the interface in a real browser |

## Assumed unless the owner objects

- Length is one amount per syllable, as in the prototype.
- Curves and voice settings keep the prototype's ranges. Size has no per-syllable range there, so it takes weight's: ±0.6.
- One undo history covers the whole project, and is not saved in the file.
- English only.
- Stage 1 keeps the prototype's colors and fonts, moved into the theme file.

## Engine problems found

- "Wait—what?" is read as a single word, because the dash has no spaces around it.
- "Dr. Smith" is read as "Drive", then a full stop.
