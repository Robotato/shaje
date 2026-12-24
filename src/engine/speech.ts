// Syllables -> a timed plan and the voice's frames. Everything that decides which sounds are spoken, and for how long.
import { syllableText, type SpokenSyllable } from './arpabet.ts';
import { compileArpabet, type Consonant, type Plan, type TimeSpan } from './text-engine.ts';
import { FRAME_SECONDS } from './timing.ts';
import type { VoiceFrame } from './voice.ts';

/** How a phrase's melody closes. "none" means the phrase carries on. */
export type Ending = 'none' | 'continuing' | 'falling' | 'rising';
const ENDING_MARKS: Record<Ending, string> = { none: '', continuing: ',', falling: '.', rising: '?' };

export interface TimedSyllable extends SpokenSyllable {
  /** Stretches the syllable: 1 = as the engine reads it, 2 = twice as long. */
  length: number;
  /** Milliseconds of silence before the next syllable, or null to use the engine's own. */
  silenceAfter: number | null;
  ending: Ending;
}

export interface Speech {
  plan: Plan;
  /** One per syllable. */
  times: TimeSpan[];
  frames: VoiceFrame[];
  duration: number;
}

/** The engine's own reading, before lengths and silences. This is the only part that needs the text engine. */
export function readAloud(syllables: TimedSyllable[], speed: number): { plan: Plan; times: TimeSpan[] } {
  const last = syllables.length - 1;
  const arpabet = syllables.map((syllable, i) => {
    const isUnfinished = i === last && syllable.ending === 'none';
    return syllableText(syllable) + ENDING_MARKS[isUnfinished ? 'falling' : syllable.ending];
  });
  return compileArpabet(arpabet.join(' '), speed, syllables.length);
}

/** Applies lengths and silences to a reading. */
export function arrangeSpeech(reading: { plan: Plan; times: TimeSpan[] }, syllables: TimedSyllable[]): Speech {
  const { plan, times } = retime(reading, syllables);
  return { plan, times, frames: framesFromPlan(plan), duration: plan.duration };
}

/** Voice fades over this long into and out of a silence that interrupts it, so it does not click. */
const FADE_SECONDS = 0.02;
/** Gaps shorter than this are rounding, not silence. */
const SMALLEST_GAP = 1e-6;

/**
 * Moves everything in the plan to its new time.
 *
 * Old and new time are two lists of matching points: each syllable's start and end, plus the end of the line. Anything
 * between two points moves in proportion. Where a silence is inserted into continuous speech, one old moment becomes
 * two new ones, so the plan is cut there.
 */
function retime({ plan, times }: { plan: Plan; times: TimeSpan[] }, syllables: TimedSyllable[]): { plan: Plan; times: TimeSpan[] } {
  const newTimes: TimeSpan[] = [];
  const cuts: { at: number }[] = []; // moments of continuous speech that a silence now interrupts
  let shift = 0; // how much later than before everything now happens
  let newDuration = 0;
  times.forEach((time, i) => {
    const start = time.start + shift;
    newTimes.push({ start, end: start + (time.end - time.start) * syllables[i].length });
    shift += (time.end - time.start) * (syllables[i].length - 1);

    const isLast = i === times.length - 1;
    const nextStart = isLast ? plan.duration : times[i + 1].start;
    const engineGap = nextStart - time.end;
    const chosenGap = syllables[i].silenceAfter;
    if (chosenGap !== null) {
      shift += chosenGap / 1000 - engineGap;
      if (!isLast && engineGap < SMALLEST_GAP && chosenGap > 0) cuts.push({ at: time.end });
    }
    if (isLast) newDuration = plan.duration + shift;
  });

  /** New time for a moment. At a cut, `side` says whether it belongs to the speech before or after. */
  const move = (t: number, side: 'before' | 'after' = 'after'): number => {
    if (t <= times[0].start) return t;
    for (let i = 0; i < times.length; i++) {
      const { start, end } = times[i];
      const isInside = t < end || (t === end && side === 'before');
      if (isInside) return newTimes[i].start + (t - start) * syllables[i].length;
      const isLast = i === times.length - 1;
      const nextStart = isLast ? plan.duration : times[i + 1].start;
      const newNextStart = isLast ? newDuration : newTimes[i + 1].start;
      if (t < nextStart || (t === nextStart && side === 'before')) {
        if (syllables[i].silenceAfter === null) return newTimes[i].end + (t - end);
        const progress = nextStart > end ? (t - end) / (nextStart - end) : 0;
        return newTimes[i].end + progress * (newNextStart - newTimes[i].end);
      }
    }
    return newDuration + (t - plan.duration);
  };
  /** Moves a consonant or closure. One that spans a cut stays whole, on the side where most of it lies. */
  const moveSpan = ({ start, end }: TimeSpan): TimeSpan => {
    const cut = cuts.find(c => start < c.at && end > c.at);
    if (!cut) return { start: move(start), end: move(end, 'before') };
    return (start + end) / 2 < cut.at
      ? { start: move(start), end: move(cut.at, 'before') + end - cut.at }
      : { start: move(cut.at, 'after') - (cut.at - start), end: move(end, 'before') };
  };

  const consonants: Consonant[] = plan.consonants.map(consonant => {
    const span = moveSpan(consonant);
    const isPop = consonant.kind === 'burst' || consonant.kind === 'affricate';
    if (isPop) span.end = span.start + consonant.end - consonant.start; // a stretched pop stops sounding like one
    return { ...consonant, ...span };
  });

  let knots = plan.knots;
  for (const cut of cuts) knots = silenceKnotsAround(knots, cut.at);
  const movedKnots = knots.map((knot, i) => {
    const isFirstOfPair = knots[i + 1]?.t === knot.t;
    return { ...knot, t: move(knot.t, isFirstOfPair ? 'before' : 'after') };
  });

  return {
    times: newTimes,
    plan: {
      ...plan,
      duration: newDuration,
      knots: movedKnots,
      consonants,
      stopClosures: plan.stopClosures.map(closure => ({ ...closure, ...moveSpan(closure) })),
      landmarks: (plan.landmarks ?? []).map(t => move(t)), // the engine rejects a plan without landmarks
    },
  };
}

type Knot = Plan['knots'][number];

/** Fades the voice out before a moment and back in after it, leaving two silent knots at the moment itself. */
function silenceKnotsAround(knots: Knot[], moment: number): Knot[] {
  const fadeStart = moment - FADE_SECONDS;
  const fadeEnd = moment + FADE_SECONDS;
  const faded = (knot: Knot): Knot => {
    const level = Math.min(1, Math.abs(knot.t - moment) / FADE_SECONDS);
    return level === 1 ? knot : { ...knot, av: (knot.av ?? 0) * level, ah: (knot.ah ?? 0) * level };
  };
  const silent = faded(knotAt(knots, moment));
  const edges = [knotAt(knots, fadeStart), silent, { ...silent }, knotAt(knots, fadeEnd)];
  const isEdge = (knot: Knot) => knot.t === fadeStart || knot.t === moment || knot.t === fadeEnd;
  return [...knots.filter(knot => !isEdge(knot)).map(faded), ...edges].sort((a, b) => a.t - b.t);
}

/** The plan's values at any moment, blended between its knots. */
function knotAt(knots: Knot[], t: number): Knot {
  const next = clampIndex(knots.findIndex(knot => knot.t > t), knots.length);
  const from = knots[next - 1];
  const to = knots[next];
  const progress = blendBetween(from.t, to.t, t);
  const blended: Record<string, unknown> = { ...from, t };
  for (const [name, value] of Object.entries(from)) {
    const target = (to as unknown as Record<string, unknown>)[name];
    if (name !== 't' && typeof value === 'number' && typeof target === 'number') blended[name] = value + (target - value) * progress;
  }
  return blended as unknown as Knot;
}
const clampIndex = (found: number, count: number) => (found === -1 ? count - 1 : Math.max(1, found));
const blendBetween = (from: number, to: number, t: number) => Math.min(1, Math.max(0, (t - from) / (to - from || 1)));

const DEFAULT_NASAL_ZERO_HZ = 1520;

/** Samples the plan every 10 ms. */
function framesFromPlan(plan: Plan): VoiceFrame[] {
  const { knots } = plan;
  const frames: VoiceFrame[] = [];
  let next = 1;
  for (let t = 0; t <= plan.duration; t += FRAME_SECONDS) {
    while (next < knots.length - 1 && knots[next].t <= t) next++;
    const from = knots[next - 1];
    const to = knots[next];
    const progress = blendBetween(from.t, to.t, t);
    const at = (name: 'f0' | 'av' | 'f1' | 'f2' | 'f3' | 'f4' | 'wNas' | 'nasZeroHz' | 'ah' | 'wLat') =>
      (from[name] ?? 0) + ((to[name] ?? 0) - (from[name] ?? 0)) * progress;
    frames.push({
      pitch: Math.round((1000 * at('f0')) / plan.f0Ref),
      voicing: Math.round(100 * at('av')),
      formant1: Math.round(at('f1')),
      formant2: Math.round(at('f2')),
      formant3: Math.round(at('f3')),
      formant4: Math.round(at('f4')),
      nasality: Math.round(100 * at('wNas')),
      nasalZeroHz: Math.round(at('nasZeroHz') || DEFAULT_NASAL_ZERO_HZ),
      breath: Math.round(100 * at('ah')),
      laterality: Math.round(100 * at('wLat')),
    });
  }
  return frames;
}
