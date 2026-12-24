// Repeatable random numbers. Changing anything here changes how every saved line sounds.

const FNV_OFFSET = 0x811c9dc5, FNV_PRIME = 0x01000193;     // standard constants of the 32-bit FNV-1a hash

// Text -> a function that works like Math.random, but always gives the same sequence for the same text.
export function randomFromText(text) {
  if (typeof text !== 'string' || !text) throw new TypeError('a seed must be non-empty text');
  let state = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), FNV_PRIME);
  return () => {                                           // the mulberry32 generator
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
