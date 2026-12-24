# Implementation ledger

Where the build stands, and the technical choices made along the way. What Shaje should do is in the [design brief](../design/design-brief.md).

## Status

| Stage | Status |
|---|---|
| 1. One node | In progress: see below, and the [plan](stage-1-plan.md) |
| 2. Effects | Not started |
| 3. Profiles | Not started |
| 4. The graph | Not started |
| 5. Export | Not started |

Done before stage 1: voices are repeatable, seeded from the node ID (`createVoice` in `line-reading/src/voice.js`).

### Stage 1 steps

| Step | Status |
|---|---|
| 1. Foundations | Done |
| 2. Engine | Done. Owner compared the limiters by ear and approved ours |
| 3. Utterance and project format | Done |
| 4. A page that speaks | Done. Owner tried it, including on a phone |
| 5. Syllable row | Built. Owner to try |
| 6. Curve window | Built. Owner to judge how drawing feels |
| 7. Silences | Not started |
| 8. Text editing with preview | Not started |
| 9. Finish | Not started |

## Technical choices

| Choice | Why |
|---|---|
| The app lives at the repository root. Engine code and its tests are copied there in stage 1, and `line-reading/` stays as a reference. | Agreed with the owner |
| TypeScript | Types document the Utterance and the save format for the next person, and catch mistakes when either changes |
| React for the interface | The most widely known option, so the easiest to fork. The interface has too much linked state for hand-written page updates |
| The engine never imports React or touches the page | It can run in a worker and in tests, and the interface can be replaced without changing any sound |
| Vite to build, Vitest and Playwright to test | The usual companions to the above. Playwright covers the interface in a real browser |
| The text engine's separate WebAssembly file, not the version with it built in | The page and the worker share one download instead of loading 3.6 MB each |
| Our limiter follows the browser's compression curve, with simpler timing | Measured against Chromium on five varied lines, the difference is 31 to 51 dB below the signal. Like the browser's, it does not stop a line shouted at +9 dB from clipping |
| The page and the worker each load the text engine | Reading a line takes a few milliseconds, so the page can do it at once and always has up-to-date timing. Only the slow part, consonant noise, waits for the worker |
| The selected syllable is remembered as a place in the line, not by its ID | It stays put when a word is retyped and gets new syllables |
| Removing a syllable deletes its curves | Its ID is never used again, and undo restores both |
| The curve window is an SVG, not a canvas | Its colors come from the theme file like everything else, and browser tests can inspect it. Drawing on a 5.5 second line took about 12 ms per screen update with the processor slowed 4 times |
| A second finger within 0.3 seconds cancels what the first one did | Fingers never land together, so a pinch would otherwise leave a small edit behind |
| Drawing stores one point per 10 ms, rounded to 0.001 | Finer than the engine can use, and keeps files readable |

## Assumed unless the owner objects

- Drawing over your own earlier curve replaces that part of it. The result is still added to the engine's melody and, later, to effects.
- Anything drawn over a silence between syllables is dropped, since curves belong to syllables.
- Moving less than 3 pixels is a tap, which selects a syllable and never edits.
- The gray line of resulting pitch shows only while editing pitch.
- Arrow keys on the curve window choose a syllable and shift its curve.
- "Follow playback" is remembered by the browser, not saved in the project.
- Changing one syllable's sounds keeps its stress, unless a stress number is typed.
- An added syllable is a weak "uh". It goes before any silence, so a silence after a word stays after it.
- Removing a syllable moves the silence the user set after it to the syllable before, unless that has its own.
- "Reset length and curves" leaves stress, sounds and silences alone, as in the prototype.
- Length is one amount per syllable, as in the prototype.
- Curves and voice settings keep the prototype's ranges. Size has no per-syllable range there, so it takes weight's: ±0.6.
- One undo and redo history covers the whole project, and is not saved in the file.
- Stage 1 keeps the prototype's colors and fonts, moved into the theme file.

## Open

- **License.** The repository is public but has none, so nobody else has permission to reuse it. The owner is deciding. This does not block stage 1.

## Engine problems found

- "Wait—what?" is read as a single word. Fixed in `read-line.ts`, which splits words at dashes.
- "Dr. Smith" is read as "Drive", then a full stop. Fixed in `read-line.ts` for Dr., Mr., Mrs., Ms., Prof. and St.
- Abbreviations with inner full stops are misread: "a.m." as "am", "e.g." as "egg". Not fixed. The user can correct the pronunciation.
- Only English text produces ARPAbet, so only English can be edited by syllable. Spanish and French are read with English rules. Chinese, Japanese and Russian fail with an error written in Chinese, and in a mixed line such as "Hello 世界" the Chinese is skipped without warning.
