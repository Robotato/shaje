# Stage 1 plan: one node

**Goal:** a person can open a web page on a computer or phone, type a line, shape how it is spoken, save it, and get the same sound back later.

What it should do is in the [design brief](../design/design-brief.md). This plan covers the order of work and how each step is checked.

**Not in this stage:** effect rack controls, presets, profiles, the timeline, and zip export. The save format leaves room for all of them.

## How the code is divided

| Folder | Holds | May use |
|---|---|---|
| `src/engine/` | Text and ARPAbet to sound: both synths, curves, silences, filter, limiter | Nothing else in `src/` |
| `src/project/` | The Utterance, project format, text matching, undo, saving | `engine` |
| `src/audio/` | The Web Worker, the AudioWorklet and the cache | `engine`, `project` |
| `src/ui/` | React components and the theme file | Everything |

Only `src/ui/` and the playback half of `src/audio/` touch the page. Everything else is tested in Node.

```
             change of source              change of voice or curves
                    │                                  │
Web Worker: compile and render noise ──→ AudioWorklet: voice + noise → filter → limiter → speakers
                    │
                    └──→ the same code, run without a sound card ──→ WAV
```

Playback and WAV run the same function, so there is no second rendering loop to keep in step.

## The save format

A draft, to be settled in step 3. Shortened to one word:

```json
{
  "format": "shaje-project", "formatVersion": 1,
  "engines": { "klatt-lf-synth": "0.7.3", "klatt-syn": "1.0.9" },
  "nextNodeNumber": 2, "root": "n0001",
  "nodes": {
    "n0001": {
      "name": "", "character": "",
      "voice": { "size": 0.4, "weight": 0.45, "pitch": 175, "melody": 1, "speed": 0.85 },
      "source": {
        "text": "money.", "nextSyllableNumber": 3,
        "words": [{
          "text": "money.", "ending": "falling", "setByUser": [],
          "syllables": [
            { "id": "s1", "phones": "M AH", "stress": 1, "length": 1, "silenceAfter": null, "setByUser": ["stress"] },
            { "id": "s2", "phones": "N IY", "stress": 0, "length": 1, "silenceAfter": null, "setByUser": [] }
          ]
        }]
      },
      "rack": [],
      "edits": { "s1": { "pitch": [[0, 0], [0.4, 2.5], [1, 1]] } },
      "links": [], "selectedLink": null
    }
  }
}
```

- `setByUser` separates the user's choices from the engine's reading, which text editing depends on.
- `silenceAfter: null` means "follow the engine". A number is milliseconds.
- Each curve point is `[position from 0 to 1, offset]`, stored as drawn.
- ID counters only go up, even after undo, so an ID is never reused.

## Steps

Each step ends with its checks passing, the ledger updated, and `main` working. **Owner** marks a point where I stop for your judgment.

### 1. Foundations

TypeScript, React, Vite, Vitest and Playwright at the repository root. Pinned engines with the `klatt-syn` patch. Tests run on every push, and `main` is published to GitHub Pages.

- **Check:** a placeholder page loads from the published address.
- **Owner:** turn on Pages once, under the repository's Settings → Pages → Source: GitHub Actions.

### 2. Engine

Bring over `line-reading/src/` and its tests as TypeScript. Move in the sound code that lives in the prototype's page: melody, loudness correction, noise level. Add a size curve, and our own low-pass filter and limiter at 44.1 kHz.

- **Check:** before the filter and limiter, output matches the prototype's sample for sample.
- **Check:** the same line rendered twice is identical after the limiter.
- **Owner:** compare the prototype's limiter and ours in paired WAV files of about five lines.

### 3. Utterance and project format

The Utterance, with timing worked out on request. The effect interface, with manual edits as its first user. Interpolated curves, blended where syllables meet. Silences and phrase endings as separate things. The project format, with checks on opening a file.

- **Check:** saving and reloading gives identical audio.
- **Check:** a curve stays with its syllable when another syllable is added, removed or stretched. Shortening then lengthening a syllable restores its curve exactly.
- **Check:** applying an effect leaves the original Utterance unchanged.
- **Check:** a rising ending keeps its rise when its silence is cut to 30 ms.
- **Check:** a silence inserted inside a word does not click.

### 4. A page that speaks

Text box, character name, voice settings as sliders or XY pad, fullness label, play, loop, undo, autosave, opening and saving files, and WAV download. The theme file starts here.

- **Check:** the page keeps responding while consonants render.
- **Check:** moving a voice slider is heard during playback.
- **Check:** closing and reopening the page loses nothing. A file made with different engine versions shows a warning.
- **Owner:** try it on your phone. I can only test in Chromium here, not in Safari on an iPhone.

### 5. Syllable row

Pronunciation with checking, stress, "stress only this", phrase endings, and length. Add, remove and change single syllables. Reset a syllable.

- **Check:** invalid ARPAbet is refused with a message naming the sound at fault.
- **Check:** every change can be undone.

### 6. Curve window

Pan, zoom, Syllable shift and Draw for pitch, loudness, weight and size. One finger edits and two fingers move the view. Follow playback.

The window shows the user's adjustment around a zero line, with the resulting pitch faintly behind it. Drawing adds to what is underneath and never replaces it.

- **Check:** a drawn shape is what gets stored and heard, to within one 10 ms step.
- **Check:** two-finger movement never edits.
- **Owner:** judge how drawing feels, with a mouse and with a finger.

### 7. Silences

Blocks in the curve window: insert between any two syllables or after the last, drag an edge to resize, with the length in milliseconds. Resetting one returns it to the engine's length.

- **Check:** an untouched silence changes with speed, and a resized one does not.

### 8. Text editing with preview

Compare displayed words, then keep, inherit or start fresh by the brief's rules. The preview lets the user change any match before accepting.

- **Check:** the brief's example, "she stole my money" to "he stole my wallet", keeps five words and replaces two.
- **Check:** every value the user set on a kept word survives, and "the" is re-read when "apple" becomes "car".
- **Check:** cancelling the preview changes nothing.

### 9. Finish

Run the brief's checks that apply to one node, from start to finish, in the published page. Test keyboard use and phone width. Update the README and `CLAUDE.md`.

- **Owner:** make a real line with it, and decide whether stage 1 is done.

## Rules this plan adds

These fill gaps the brief leaves open.

- **Re-reading a kept word.** The engine's new reading is used only if it has the same number of syllables. Otherwise, a word the user has edited keeps its old reading, so no edit is lost.
- **A word with no syllables** has no ending of its own. The ending passes to the word before it.
- **Dashes separate words,** even without spaces, which fixes "Wait—what?".
- **Text the engine cannot speak** is kept in the line and marked, with a message. The engine otherwise skips it silently.

## Risks

| Risk | Plan |
|---|---|
| Safari on iPhone behaves differently from Chromium | You try it in step 4, before the harder interface work |
| Our limiter sounds worse than the browser's | Tune it by ear in step 2, before any lines are saved with it |
| Drawing is awkward on a small screen | You judge it in step 6, before silences build on it |
| The save format turns out wrong | The version number allows upgrades. It is settled in step 3, before anyone has files |

Tested already, in Chromium: consonants render in a Web Worker, the voice runs in an AudioWorklet, and its output for a test line is identical to Node's.
