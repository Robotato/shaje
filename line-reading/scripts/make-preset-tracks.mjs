// Regenerates the built-in phrases of the Size and Weight page. All are fully voiced, so they need no consonant noise.
import { writeFile } from 'node:fs/promises';
import { compileMultilingualUtterance } from 'klatt-lf-synth';

const FRAME_SECONDS = 0.01, STRETCH = 1.25, HELD_FRAMES = 100;
const PHRASES = { weary: 'Why are you weary?', early: 'You are rarely early.', away: 'We were all away.' };
const tracks = {};
for (const [id, label] of Object.entries(PHRASES)) {
  const plan = compileMultilingualUtterance(label, { voice: 'female', seed: 1 }).plan, knots = plan.knots, frames = [];
  for (let t = 0; t <= plan.duration; t += FRAME_SECONDS / STRETCH) {
    let next = knots.findIndex(k => k.t > t); if (next < 1) next = next < 0 ? knots.length - 1 : 1;
    const a = knots[next - 1], b = knots[next], u = Math.min(1, Math.max(0, (t - a.t) / ((b.t - a.t) || 1))), at = key => a[key] + (b[key] - a[key]) * u;
    frames.push([1000 * at('f0') / plan.f0Ref, 100 * at('av'), at('f1'), at('f2'), at('f3'), at('f4')].map(Math.round));
  }
  tracks[id] = { label, frames };
}
const held = (label, formants) => ({ label, frames: Array.from({ length: HELD_FRAMES }, () => [1000, 100, ...formants]) });
tracks.ah = held('Hold “ah”', [800, 1220, 2750, 3900]);
tracks.ee = held('Hold “ee”', [330, 2600, 3200, 4000]);
await writeFile(new URL('../data/preset-tracks.json', import.meta.url), JSON.stringify(tracks));
