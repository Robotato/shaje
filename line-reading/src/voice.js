// Voice engine shared by both pages.
//
// klatt-lf-synth turns text into a "plan": a timeline of pitch, voicing and mouth-shape values plus a
// list of consonants. klatt-syn then performs the voiced part live, 10 ms at a time, so sliders can
// change it mid-word. Consonant noise is too intricate to redo live, so it is rendered ahead of time.
import { Generator } from 'klatt-syn';
import { compileMultilingualUtterance, synthesizeFromPlan } from 'klatt-lf-synth';
import { randomFromText } from './random.js';
export { Generator };
export { encodeWav, zipOne } from './wav.js';

// size: 0 = small vocal tract, 1 = large.  weight: 0 = light, 1 = heavy.
const SMALLEST = 0.86, LARGEST = 1.30;                     // tract length relative to the source phrase
export const tractScale = size => SMALLEST * Math.pow(LARGEST / SMALLEST, size);
export const NOISE_SIZES = [0, 0.5, 1];                    // sizes at which consonant noise is pre-rendered
export const NOISE_RATE = 22050;
const FRAME_SECONDS = 0.01, SPEED = 0.85, NASAL_POLE_HZ = 270;

// A voice whose noise and pitch flutter depend only on the node ID, so a line renders the same every time.
// Make a new one at the start of every render, including each pass of a loop: besides its random numbers, a
// Generator carries filter and timing state over from what it last played.
export function createVoice(nodeId, sampleRate) {
  const random = randomFromText(nodeId);
  let wasUsed = false;
  const voice = new Generator({ sampleRate, glottalSourceType: 1, random: () => { wasUsed = true; return random(); } });
  // The constructor draws one number for flutter. An unpatched klatt-syn ignores ours and silently uses Math.random.
  if (!wasUsed) throw new Error('klatt-syn is not patched, so renders would not be repeatable. Run: npx patch-package');
  return voice;
}

// One 10 ms control frame -> synth parameters. This is where the sliders override the text's own values.
// track = [f0 (per mille), voicing %, F1, F2, F3, F4, nasality %, nasal zero Hz, aspiration %, laterality %]
export function frameParams(track, { size, weight, pitch }, extraGainDb = 0) {
  const [f0Rel, av, f1, f2, f3, f4, nasal = 0, nasalZero = 1520, breath = 0, lateral = 0] = track;
  const k = 1 / tractScale(size), light = 1 - weight, voiced = av > 1, voiceDb = voiced ? 20 * Math.log10(av / 100) : -99;
  const n = nasal / 100, softBreath = voiced ? -46 + 18 * light + voiceDb : -99, ownBreath = breath > 1 ? -12 + 20 * Math.log10(breath / 100) : -99;
  return {
    duration: 1, f0: pitch * f0Rel / 1000, flutterLevel: 0.15,
    openPhaseRatio: 0.36 + 0.54 * light,                   // heavy folds stay closed longer
    tiltDb: 20 * Math.pow(light, 1.3),                     // light folds lose their upper harmonics
    breathinessDb: -99, gainDb: extraGainDb + 4.5 * n + 1.95 * lateral / 100, agcRmsLevel: 0,
    // The nasal pole and zero cancel when nasality is 0 and separate as it rises.
    nasalFormantFreq: NASAL_POLE_HZ * k, nasalFormantBw: 100,
    nasalAntiformantFreq: (NASAL_POLE_HZ + (nasalZero - NASAL_POLE_HZ) * n) * k, nasalAntiformantBw: 100,
    oralFormantFreq: [f1, f2, f3, f4, 4700, 5500].map(f => f * k),
    oralFormantBw: [80 + 92 * n, 100 + 56 * n, 150 + 42 * n, 220 + 36 * n, 300, 400],
    cascadeEnabled: true, cascadeVoicingDb: voiceDb,
    cascadeAspirationDb: Math.max(softBreath, ownBreath), cascadeAspirationMod: voiced ? 0.5 : 0,
    parallelEnabled: false, parallelVoicingDb: -99, parallelAspirationDb: -99, parallelAspirationMod: 0.5,
    fricationDb: -99, fricationMod: 0.5, parallelBypassDb: -99, nasalFormantDb: NaN, oralFormantDb: [0, 0, 0, 0, 0, 0],
  };
}

const FREQUENCY_FIELDS = ['bpLow', 'bpHigh', 'zeroHz', 'peak1', 'peak2', 'peak3', 'peak1End', 'peak2End', 'bw1', 'bw2', 'bw3', 'jetLow', 'jetHigh', 'earDipHz', 'softLpHz'];
export function scaleConsonant(c, k) {
  const out = { ...c };
  for (const f of FREQUENCY_FIELDS) if (typeof out[f] === 'number') out[f] = Math.min(out[f] * k, NOISE_RATE * 0.47);
  return out;
}
// Silence before a pop: how much of the voice gets through at each sample.
export function closureGain(closures, length) {
  const g = new Float32Array(length).fill(1);
  for (const c of closures) {
    const a = Math.floor(c.start * NOISE_RATE), b = Math.min(length - 1, Math.ceil(c.end * NOISE_RATE));
    const fadeIn = (c.fadeInMs || 6.5) * NOISE_RATE / 1000, fadeOut = (c.fadeOutMs || 4.2) * NOISE_RATE / 1000;
    for (let i = Math.max(0, a); i <= b; i++) {
      const m = Math.min(1, (i - a) / fadeIn, (b - i) / fadeOut);
      g[i] = Math.min(g[i], Math.pow(10, (c.attenDb ?? -48) * m / 20));
    }
  }
  return g;
}
export function framesFromPlan(plan) {
  const k = plan.knots, frames = [];
  let j = 1;
  for (let t = 0; t <= plan.duration; t += FRAME_SECONDS) {
    while (j < k.length - 1 && k[j].t <= t) j++;
    const a = k[j - 1], b = k[j], u = Math.min(1, Math.max(0, (t - a.t) / ((b.t - a.t) || 1)));
    const at = n => (a[n] ?? 0) + ((b[n] ?? 0) - (a[n] ?? 0)) * u;
    frames.push([1000 * at('f0') / plan.f0Ref, 100 * at('av'), at('f1'), at('f2'), at('f3'), at('f4'), 100 * at('wNas'), at('nasZeroHz') || 1520, 100 * at('ah'), 100 * at('wLat')].map(Math.round));
  }
  return frames;
}
// Text -> { frames, noise, gate }. Consonant noise is isolated by rendering with and without consonants and subtracting.
export async function phraseFromText(text, breathe = async () => {}) {
  const plan = compileMultilingualUtterance(text, { voice: 'female', seed: 1, speed: SPEED, lang: 'en' }).plan;
  if (!plan.knots.some(k => k.av > 0.05) && !plan.consonants.length) throw new Error('nothing to say');
  const render = consonants => synthesizeFromPlan({ ...plan, consonants }, { sampleRate: NOISE_RATE }).pcm;
  const noise = [];
  let length = Math.ceil(plan.duration * NOISE_RATE);
  if (plan.consonants.length) {
    await breathe();
    const voiceOnly = render([]); length = voiceOnly.length;
    for (const s of NOISE_SIZES) {
      await breathe();
      noise.push(render(plan.consonants.map(c => scaleConsonant(c, 1 / tractScale(s)))).map((x, i) => x - voiceOnly[i]));
    }
  }
  return { label: text, frames: framesFromPlan(plan), noise, gate: closureGain(plan.stopClosures, length) };
}
// Read noise and gate at a time in seconds, blending the two nearest pre-rendered sizes.
export function readNoise(phrase, seconds, size) {
  if (!phrase.noise || !phrase.noise.length) return 0;
  const p = seconds * NOISE_RATE, i = Math.floor(p), u = p - i, s = size * (NOISE_SIZES.length - 1), a = Math.min(NOISE_SIZES.length - 2, Math.floor(s)), v = s - a;
  const at = n => { const x = phrase.noise[n]; return i + 1 < x.length ? x[i] * (1 - u) + x[i + 1] * u : 0; };
  return at(a) * Math.cos(v * Math.PI / 2) ** 2 + at(a + 1) * Math.sin(v * Math.PI / 2) ** 2;
}
export function readGate(phrase, seconds) {
  if (!phrase.gate) return 1;
  const i = Math.floor(seconds * NOISE_RATE); return i < phrase.gate.length ? phrase.gate[i] : 1;
}
