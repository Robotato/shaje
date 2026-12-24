// Repeatable random numbers. Changing anything here changes how every saved line sounds.

const FNV_OFFSET = 0x811c9dc5; // standard constants of the 32-bit FNV-1a hash
const FNV_PRIME = 0x01000193;

/** Returns a function that works like Math.random, but always gives the same sequence for the same text. */
export function randomFromText(text: string): () => number {
  if (!text) throw new TypeError('A seed must be non-empty text.');
  let state = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), FNV_PRIME);

  // The mulberry32 generator.
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
