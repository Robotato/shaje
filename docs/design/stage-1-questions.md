# Stage 1: open design questions

Nothing here is decided until the project owner answers. Record each answer in the design brief, then delete the question. Engine behavior quoted below was measured on klatt-lf-synth 0.7.3.

## 1. How are drawn curves stored and stretched?

The owner suggested interpolation. Recommended details:

- Store the points as drawn, each with a position from 0 to 1 and an offset. Interpolate only when reading them, and never save the interpolated result, so shortening a syllable and lengthening it again loses nothing.
- Interpolate in straight lines. Smoother curves can overshoot past what was drawn.
- Where two syllables meet at different values, blend over about 40 ms around the join only. The prototype smooths the whole line, which would blur drawn detail.

## 2. What does the user draw: the result or the offset?

The brief stores offsets. It does not say whether the curve window shows the offset itself (a flat line at zero until edited) or the resulting pitch (the engine's melody plus effects plus edits). The case to settle is a syllable that already has vibrato: if the user draws a smooth line through it, should the vibrato survive?

## 3. What counts as a word?

One displayed word can be several spoken words: "42" is read as "forty two", and "$5.50" as "five dollars and fifty cents".

Recommended: compare text by displayed word, separated by spaces. Each displayed word holds all the syllables spoken for it, possibly none, so syllables can be removed without removing text.

## 4. Which parts of a kept word are kept?

The brief says a kept word keeps its pronunciation. But the engine picks some pronunciations from context: "the" is `DH IY0` in "The apple" and `DH AX0` in "The car". Keeping everything would leave the wrong "the" after changing "apple" to "car".

Recommended: keep whatever the user set, and let the engine re-read the rest. This means storing which values the user set.

For a replaced word with the same syllable count ("money" to "wallet"), recommended: inherit curves, lengths, silences and any stress the user set, but never pronunciation.

## 5. How do silences behave?

- **Speed.** The engine's pauses scale with speed: a full stop is 700 ms at speed 0.5 and 219 ms at 1.6. Recommended: a silence follows the engine until the user resizes it, then stays at that length in milliseconds.
- **Line ends.** The brief only mentions silences between syllables. Recommended: also allow one after the last syllable, to control the gap before the next node.

## 6. Who applies the final filter and limiter?

The prototype uses the browser's own low-pass filter and compressor, whose output can differ between browsers and versions.

Recommended: write both in the engine and run everything at 44.1 kHz. Playback and export would then share one path, and "identical audio" could be tested from start to finish. The catch is that the limiter would not sound exactly like the prototype's, so the owner should compare the two by ear.

## 7. How do people open the app?

Phones cannot easily open a local HTML file, and AudioWorklet needs a secure page.

Recommended: publish it as a website with GitHub Pages, and drop the prototype's single-file format.

## 8. What license does Shaje have?

The repository is public but has no license, so nobody else has permission to fork and reuse it. This does not block stage 1.
