// Line editor engine: text -> editable words and syllables -> performance the live synth can play.
import { compileMultilingualUtterance, synthesizeFromPlan } from 'klatt-lf-synth';
import { Generator, createVoice, frameParams, framesFromPlan, scaleConsonant, closureGain, tractScale, readNoise, readGate, NOISE_SIZES, NOISE_RATE } from './voice.js';
export { Generator, createVoice, frameParams, readNoise, readGate };
export { encodeWav, zipOne } from './wav.js';

export const VOWELS = ['AA', 'AE', 'AH', 'AO', 'AW', 'AX', 'AXR', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW'];
export const CONSONANTS = ['B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N', 'NG', 'P', 'R', 'S', 'SH', 'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH'];
const compile = (input, speed) => compileMultilingualUtterance(input, { voice: 'female', seed: 1, lang: 'en', speed });
const spoken = result => result.groundTruth.syllables.filter(s => s.phonetic);
export const NEUTRAL = { length: 1, pitch: 0, loudness: 0, weight: 0 };   // x, semitones, dB, slider fraction
const newSyllable = s => ({ phones: s.arpabet.replace(/\d/g, ''), stress: +(s.arpabet.match(/\d/) || ['0'])[0], ...NEUTRAL });

// Text -> words. Each word: { text, pause: '' | ',' | '.' | '?', syllables: [{ phones, stress, length, pitch, loudness, weight }] }
export function wordsFromText(text) {
  const sylls = spoken(compile(text, 1)), words = [];
  if (!sylls.length) throw new Error('nothing to say');
  const marks = (text.replace(/(\d)[.,](?=\d)/g, '$1').match(/[,;:.!?…—]+(?=\s|$)/g) || []).map(m => /\?/.test(m) ? '?' : /[.!…]/.test(m) ? '.' : ',');
  const ends = [];                                         // index of each word followed by silence
  sylls.forEach((s, i) => {
    if (s.wordInitial || !words.length) words.push({ text: (s.word || s.text).replace(/[,;:.!?…]+$/, ''), pause: '', syllables: [] });   // the engine leaves dots on "there..."
    words[words.length - 1].syllables.push(newSyllable(s));
    const gap = i + 1 < sylls.length ? sylls[i + 1].xmin - s.xmax : 1;
    if (gap > 0.2) ends.push([words.length - 1, gap]);
  });
  const matched = marks.length === ends.length || marks.length === ends.length - 1;
  ends.forEach(([w, gap], i) => { words[w].pause = i === ends.length - 1 ? (marks.length && /\?["')\]]*\s*$/.test(text) ? '?' : '.') : matched ? marks[i] : gap < 0.35 ? ',' : '.'; });
  return words;
}

// A hand-typed pronunciation -> syllables. Throws { badPhone } so the page can say exactly what was wrong.
export function syllablesFromPronunciation(typed) {
  const tokens = typed.toUpperCase().replace(/[-.·,/|]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    const p = t.replace(/[012]$/, '');
    if (!VOWELS.includes(p) && !(CONSONANTS.includes(p) && p === t)) throw { badPhone: t };
  }
  if (!tokens.some(t => VOWELS.includes(t.replace(/\d/, '')))) throw { noVowel: true };
  const single = tokens.filter(t => VOWELS.includes(t.replace(/\d/, ''))).length === 1;
  return spoken(compile(tokens.map(t => VOWELS.includes(t) ? t + (single ? '1' : '0') : t).join(' '), 1)).map(newSyllable);
}

const FULL_VOWEL = { AX: 'AH', AXR: 'ER' };                // reduced vowels cannot carry stress
export const syllableText = s => s.phones.split(' ').map(p => VOWELS.includes(p) ? (s.stress && FULL_VOWEL[p] || p) + s.stress : p).join(' ');
export const wordPronunciation = w => w.syllables.map(syllableText).join(' ');

// Words -> base plan and syllable times, before any length, pitch, loudness or weight handles.
export function composeLine(words, speed) {
  const input = words.map((w, i) => wordPronunciation(w) + (w.pause || (i === words.length - 1 ? '.' : ''))).join(' ');
  const result = compile(input, speed), times = spoken(result).map(s => ({ start: s.xmin, end: s.xmax }));
  const expected = words.reduce((n, w) => n + w.syllables.length, 0);
  if (times.length !== expected) throw new Error(`syllable count changed: ${expected} -> ${times.length}`);
  return { plan: result.plan, times };
}

// Apply the length handles by warping time. Pops keep their own duration; everything else stretches.
export function stretchLine({ plan, times }, sylls) {
  const starts = []; let shift = 0;
  times.forEach((t, i) => { starts.push(t.start + shift); shift += (t.end - t.start) * (sylls[i].length - 1); });
  const total = shift;
  const warp = t => {
    let before = 0;
    for (let i = 0; i < times.length; i++) {
      const { start, end } = times[i];
      if (t < start) return t + before;
      if (t < end) return starts[i] + (t - start) * sylls[i].length;
      before = starts[i] + (end - start) * sylls[i].length - end;
    }
    return t + total;
  };
  const consonants = plan.consonants.map(c => {
    const start = warp(c.start), pop = c.kind === 'burst' || c.kind === 'affricate';
    return { ...c, start, end: pop ? start + c.end - c.start : warp(c.end) };
  });
  return {
    times: times.map((t, i) => ({ start: starts[i], end: starts[i] + (t.end - t.start) * sylls[i].length })),
    plan: { ...plan, duration: plan.duration + total, landmarks: (plan.landmarks || []).map(warp), consonants, knots: plan.knots.map(k => ({ ...k, t: warp(k.t) })), stopClosures: plan.stopClosures.map(c => ({ ...c, start: warp(c.start), end: warp(c.end) })) },
  };
}

// One value per 10 ms frame for each live handle, with 40 ms ramps so syllables join smoothly.
export function handleCurves(times, sylls, frameCount) {
  const curves = {};
  for (const key of ['pitch', 'loudness', 'weight']) {
    const raw = new Float32Array(frameCount); let s = 0;
    for (let f = 0; f < frameCount; f++) {
      const t = f * 0.01;
      while (s < times.length - 1 && t > (times[s].end + times[s + 1].start) / 2) s++;
      raw[f] = sylls[s][key];
    }
    curves[key] = raw.map((_, f) => { let sum = 0, n = 0; for (let j = Math.max(0, f - 2); j <= Math.min(frameCount - 1, f + 2); j++) { sum += raw[j]; n++; } return sum / n; });
  }
  return curves;
}

export const framesOf = plan => framesFromPlan(plan);

// Consonant noise, isolated by rendering with and without consonants and subtracting. The slow step.
export async function renderNoise(plan, breathe = async () => {}) {
  const render = consonants => synthesizeFromPlan({ ...plan, consonants }, { sampleRate: NOISE_RATE }).pcm;
  if (!plan.consonants.length) return { noise: [], gate: closureGain(plan.stopClosures, Math.ceil(plan.duration * NOISE_RATE)) };
  await breathe();
  const voiceOnly = render([]), noise = [];
  for (const size of NOISE_SIZES) {
    await breathe();
    noise.push(render(plan.consonants.map(c => scaleConsonant(c, 1 / tractScale(size)))).map((x, i) => x - voiceOnly[i]));
  }
  return { noise, gate: closureGain(plan.stopClosures, voiceOnly.length) };
}
