# Shaje: design brief

Items marked **[Proposed]** are suggestions the project owner has not approved yet. Ask before building on them. Everything else is decided.

## What it is

A text-to-speech performance editor for game dialogue. It gives fine-grained control over how each line is spoken (pitch, stress, weight and more, over time) and arranges lines in a dialogue graph. A chain of effects stacks variations in delivery, such as uptalk or an accent. Speech comes from Klatt-style synthesis, for a sound that is retro but intelligible and highly adjustable.

It runs in the browser, on desktop and phones, as a website published with GitHub Pages. The main target is Godot, but nothing in the output should depend on it.

It is designed and tested for English. Text in other languages is not blocked, but gets no special support.

## Name and look

**Shaje** (SHAH-jeh) is the Coptic word ϣⲁϫⲉ, "word" or "to speak".

- **Icon:** the letter ϣ. **[Proposed]** Draw it as an SVG, since many fonts lack Coptic letters.
- **Style:** 8-bit meets a long-buried Coptic library of Gnostic texts.
- **Keep it simple.** The look must never slow down building or testing. Keep all colors, fonts and borders in one theme file, so the style can change without touching the features.

## Starting point

Build on the `line-reading` project, in the folder of that name. Shaje itself lives at the repository root, and `line-reading` stays as a reference. Keep its engine code (`src/`), its tests, and every feature of the Line Reading page, including the fullness label, follow-playback toggle, undo and pronunciation checks. Add redo, which it lacks. Its README explains how text becomes sound and lists known traps. The XY pad comes from its other page, Size and Weight.

Replace three things:

- **The per-syllable sliders,** with the curve window described below.
- **Main-thread rendering.** Consonant noise took 0.2 to 0.4 seconds to render per second of speech in testing, and it freezes the page meanwhile. Move it to a Web Worker and cache the result per node.
- **ScriptProcessorNode,** which is deprecated, with an AudioWorklet.

Also replace the browser's low-pass filter and limiter with our own, and run all sound at 44.1 kHz, so playback and exports match and browsers differ as little as possible. The limiter softens peaks but has no hard ceiling, so a very loud line can clip.

## Core concepts

### Project

A project is a directed graph of nodes with a single root. Loops are allowed. It is saved to and loaded from disk.

### Node

One line of dialogue. It stores:

- A stable ID, assigned once and never reused
- An optional custom name
- An optional character name
- Voice settings: pitch, melody, size, weight, speed
- The source: text, and the words and syllables read from it, with pronunciation, stress, phrase endings, lengths and silences
- An effect rack
- The user's curves
- Its outgoing links, in the order they were added, and which one is selected

### How a node becomes sound

```
Source  →  Effect rack  →  Manual edits (pinned last)  →  Sound
```

1. **Source:** everything that decides which sounds are spoken and how long they last. Pronunciation fixes come first so that an accent still applies to a corrected word. Lengths and silences come first because some effects depend on real time: a 5 Hz vibrato stretched to 180% afterwards would slow to 2.8 Hz.
2. **Effect rack:** effects, in order.
3. **Manual edits:** the user's curves. They are final adjustments, added to whatever is underneath and never replacing it, so vibrato can still be heard through a smooth line drawn over it. Internally this is an effect like any other, pinned to the end. Allowing more of them mid-chain later should need no change to the save format.

### Utterance

The object passed along this chain. It holds the ARPAbet syllables **and** the performance curves, so any effect can change either.

Rules that keep this safe:

- **Every syllable has a stable ID.** Curves belong to a syllable, not to a time in the line.
- **Curve positions run from 0 to 1 within a syllable.** Changing sounds changes durations: dropping the R's from "Park the car in the yard" shortened "park" from 317 to 274 ms.
- **Curves are stored as drawn and interpolated when read,** in straight lines between points, so stretching a syllable and shrinking it again loses nothing. Where two syllables meet at different values, the join is blended over about 40 ms.
- **Curves are offsets that add up.** If Uptalk adds 4 semitones and the user draws −1, the result is +3. Offsets apply to the engine's own reading, so when stress changes the natural melody, the user's edits move with it. Limits are applied once, at the end.
- **Timing is worked out on request.** An effect that needs real durations or pitch asks the Utterance, which recompiles only if its syllables changed. Recompiling takes about 4 ms. Consonant noise is rendered once, at the end.
- **Curves on a missing syllable are kept but inactive,** and return if the syllable does. An effect that splits or merges syllables must say which new syllables inherit which curves.

### Editing a line's text

Correcting one word must not throw away the work on the others.

A word here is a displayed word. It holds every syllable spoken for it, which may be several spoken words ("42" is "forty two") or none.

1. The new text is compared with the old, word by word, to find what was kept, added, removed or replaced.
2. Kept words keep everything the user set: pronunciation, stress, phrase endings, lengths, silences, curves and per-syllable effect amounts. The engine re-reads the rest, because some words change with their neighbors: "the" differs in "the apple" and "the car".
3. A preview shows the result, and the user can change any match before the node is updated. Nothing is written until they accept.

For example, changing "I never said she stole my money" to "I never said he stole my wallet" keeps five words and replaces two.

- A replaced word with the same number of syllables ("money" and "wallet") inherits the old word's curves, lengths, silences, per-syllable effect amounts and any stress the user set, marked in the preview. It never inherits pronunciation. Otherwise it starts fresh.
- The preview is skipped when no edits would be lost and nothing was inherited. Undo still covers it.

Typed text takes effect only when the user applies it. Until then Play says the old line, and a small red dot marks the text as not applied. Typed pronunciations work the same way.

**Direct syllable editing.** Syllables can also be added, removed and changed one at a time in the syllable row, without touching the text. The text is then what the game displays and the syllables are what is spoken, and the two may differ.

Retyping a word's pronunciation follows the same idea as replacing a word:

- **Same number of syllables:** curves, lengths and silences carry over. Stress comes from what was typed.
- **Different number:** curves, lengths and stress start fresh. The silence after the word stays.

## Effects

There is one kind of effect. It takes an Utterance and returns a new one, and declares the controls it shows the user. Effects can be added, reordered, bypassed and removed. Any control can be a single value or vary by syllable.

Effects see the whole line, because many depend on neighboring words.

### Racks and presets

- A **rack** is a chain of effects that is itself an effect, so racks can contain racks.
- Single effects and racks can both be saved as **presets** and loaded from disk. Loading makes a copy.
- Per-syllable amounts are not saved in presets, because they belong to one line's syllables. The control's single value is saved instead.

A Boston accent, for example, would be a rack holding a sound-changing effect followed by delivery adjustments.

### First effects

- **Uptalk** (curves): bends pitch upward toward the end of a phrase.
- **Vibrato** (curves): adds a regular pitch wobble, with rate and depth. Needs real durations.
- **R-dropping** (sounds): removes R after a vowel. `K AA1 R` becomes `K AA1`. The R stays when the next sound is a vowel, even in the next word, as in "car in".

A general **sound pattern** effect, where users write their own rules, comes later. Its interface needs its own design work so it is not impenetrable. It must be able to match on neighboring sounds, across word boundaries.

### Portable effect code

Each effect is one self-contained JavaScript module that can be moved between projects and shared. Built-in effects use exactly the same interface, with no private shortcuts.

An effect module has one function that takes an Utterance and settings and returns a new Utterance. It never modifies the Utterance it was given.

**[Proposed]** It also:

- Exports an ID, a version, a name and its controls
- Does not touch the page, the network or storage
- Gives the same output for the same input. Any randomness uses a seed supplied by the app, so exports are repeatable.

**[Proposed]** Loading other people's effect code comes after the first release, and must ask the user to trust it first. Presets and racks are plain data and are safe to share. A file that uses a missing effect still opens: keep the effect and its settings, bypass it, and show a warning.

## Voice profiles

A preset holding voice settings and an effect rack, saved to and loaded from disk.

- **Save:** from any node, save its current settings as a profile.
- **Apply:** to the open node, or to all nodes selected in the timeline. Applying offers two separate choices: replace voice settings, and replace effects.
- **Warn** before anything is overwritten, saying what will be lost and on how many nodes. Applying can be undone.
- Applying happens once. Editing the profile file later does not change nodes that used it.
- Source and manual edits are never touched.

**[Proposed]** A node remembers the name of the last profile applied.

## Interface

Two panes: side by side on desktop, tabs on mobile.

- **Top bar:** file options, undo and redo, and playback. On mobile this splits, with file options at the top and playback at the bottom.
- **Timeline pane:** the graph. On desktop it is resizable and starts at about 20% of the window.
- **Node pane:** everything about the open node.

### Node pane

From top to bottom:

1. **Voice settings.** Clearly set apart from the rest, because they can be played live. Collapsible, so they do not push the line off a phone screen. Two modes:
   - **Sliders,** as in Line Reading
   - **XY pad** for size and weight with fullness zones, as in Size and Weight. Pitch and melody are vertical sliders to its left, and speed is a horizontal slider below it.
2. **The line:** text and optional character name.
3. **Syllables:** pronunciation, stress, phrase endings.
4. **Effect rack.**
5. **Curve window.**

### Curve window

Pitch, loudness, weight and size each have a curve. The window pans and zooms. Two buttons at its top right switch drawing mode:

- **Syllable shift:** drag to move a whole syllable's curve up or down, keeping its shape
- **Draw:** draw in detail, at the engine's resolution of one value per 10 ms

On touch screens, one finger edits and two fingers pan and zoom.

One curve is editable at a time, with the others shown faintly behind it.

### Stress, length and silence

These are not curves and need their own controls:

- **Stress** makes the engine redo the rhythm and melody of the whole line.
- **Length** stretches time within a syllable.
- **Silences** can be inserted between syllables or after the last one, and resized. A silence follows the engine, which shortens it as speed rises, until the user resizes it. Then it stays at that length. They appear as blocks in the curve window, resized by dragging an edge, with the length shown in milliseconds.

Separate a phrase's ending (falling, rising, continuing) from the silence after it. The engine ties them together, but they can be split: a rising ending kept its full rise when its pause was cut from 424 to 30 ms.

### Timeline pane

A table with one row per level, where a node's level is its distance from the root (breadth-first). The root is at the top and always active. Rows scroll sideways and the table scrolls vertically. Several nodes can be selected at once.

Each node is a box with:

- **Its name.** **[Proposed]** If it has none, the first few words of its text.
- **A play button.**
- **An active toggle** in the corner, gray or green, on every node except the root. **[Proposed]** Also change its icon, so it does not rely on color alone.
- **A collapsible "Goes to" section** listing its children by name, with an icon marking the active one. This replaces arrows.

How rows are shown:

- **Rows of up to five nodes** show every node.
- **Larger rows** show only the children of the active parent, with a count of how many are hidden.

**[Proposed]**

- Rows the active path does not reach are grayed out but still usable. Larger ones show all their nodes.
- An "active path only" toggle hides everything except the active path and its direct children.
- Nodes that cannot be reached from the root go in an "Unconnected" row at the bottom.
- Selecting a node highlights its parents, since there are no arrows to show them.

### Working with nodes

A few buttons sit in the timeline pane, including a toggle between two modes.

**Edit mode.** Tapping a node opens it in the node pane. A plus button adds a child to the current node.

**Select mode.** Tapping nodes selects or deselects them. Buttons:

- **Trash:** deletes the selected nodes, always after confirming
- **Apply voice profile**
- **[Proposed]** Select all nodes with a given character name

**[Proposed]** Rules the buttons need:

- **Linking to an existing node** happens in "Goes to": choose "Link to…", then tap the target. This is how loops and shared children are made. Links can be removed there too.
- **Deleting a node** does not delete its children. Any left without a parent move to "Unconnected". If the deleted node was an active child, the first remaining child becomes active. The root cannot be deleted.

## Playback

### The active path

Each node stores its *selected next node*. Following those selections from the root gives the active path. By default, the first child added is selected.

A node's toggle selects it from its parent on the active path. **[Proposed]**

- A node with no parent on the active path has its toggle disabled. Its parents' "Goes to" sections can still select it, which is how to set up a branch that is not active yet.
- Turning off an active child leaves its parent with no selection, and the path ends there.

### Controls

- Pressing play on a node plays from there. Pressing another node's play button jumps to it, including during playback.
- **Continue** sets whether playback moves on to the next node.
- **Loop** repeats. Without it, playback stops on reaching a node it has already played.

| Continue | Loop | Result |
|---|---|---|
| Off | Off | Plays one line, then stops |
| Off | On | Repeats one line |
| On | Off | Follows the active path to its end, or to a node already played |
| On | On | Follows the path, going around cycles. **[Proposed]** At a dead end, returns to where playback started |

Render the next node ahead of time so there is no gap between lines.

## Files

### Saving

Autosave to browser storage, so closing a tab loses nothing.

A project is one readable JSON file. Profiles, effect presets and racks are separate JSON files.

Every file records a format version, so old files can be upgraded, and the exact versions of `klatt-lf-synth` and `klatt-syn`, since an update could change how every line sounds. Warn when a file was made with a different version.

Saving in place only works in Chromium browsers. Elsewhere, including iPhones, the app must open files through a file input and save by downloading.

### Exporting audio

Export covers every node by default, with an option for only the active path. The result is a zip containing:

- **One WAV per node,** named with the optional custom name, then the ID: `greeting_n0042.wav`
- **A manifest** (`manifest.json`) with each node's ID, file name, character, text, duration, outgoing links and phoneme timings, plus the root node

IDs do not encode position in the graph. Adding a node would otherwise rename files the game already uses. Position lives in the manifest.

## Out of scope

- Branching conditions and variables
- Character portraits and text animation. The optional character name leaves room for these later.
- Audio post-processing, such as delay and distortion. May be revisited.
- Singing

## Build order

Each stage should be usable before starting the next.

1. **One node.** The Utterance, voice settings, syllable row, curve window, silences, text editing with preview, saving and loading. Use the full project format from the start, even with one node.
2. **Effects.** The rack, the three first effects, and presets.
3. **Profiles** and character names.
4. **The graph.** Timeline pane, active path, project playback.
5. **Export.**

### Checks that matter most

- Saving and reloading a project gives identical audio.
- A curve drawn on "car" stays on "car" when R-dropping is turned on, and is unchanged when it is turned off again.
- Changing one word of a line leaves every audio setting the user made on the other words untouched.
- A pronunciation fix still receives an accent added later.
- Vibrato keeps its rate when a syllable is made longer.
- Moving a set of effects into a rack does not change the sound.
- Adding or moving nodes never renames an existing export.
- A graph with a cycle plays, stops, and loops as the table says.
