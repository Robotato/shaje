# Shaje

A text-to-speech performance editor for game dialogue. Type a line, shape how it is spoken, and export the sound. The voice is a Klatt-style synthesizer: retro, but intelligible and highly adjustable.

**Shaje** (SHAH-jeh) is the Coptic word ϣⲁϫⲉ, "word" or "to speak".

Try it at <https://robotato.github.io/shaje/>. It is being built in stages, and currently edits one line at a time. Everything runs in your browser, and nothing you write is uploaded.

## Work on it

You need Node 22.12 or later.

```
npm ci
npm run dev
```

`npm test` runs the unit tests. `npm run test:browser` tests the built site in Chromium, which Playwright can install with `npx playwright install chromium`.

- [Design brief](docs/design/design-brief.md): what Shaje should do
- [Ledger](docs/implementation/ledger.md): how far it has got, and why it is built this way
- [CLAUDE.md](CLAUDE.md): how the code fits together
- `line-reading/`: the prototypes it grew from

## Licenses

Shaje has no license yet. The packages it includes are listed in [THIRD_PARTY_LICENSES.md](public/THIRD_PARTY_LICENSES.md).
