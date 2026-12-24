// The sounds the text engine understands. It reads anything else aloud as letters, so check before sending.

export const VOWELS = ['AA', 'AE', 'AH', 'AO', 'AW', 'AX', 'AXR', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW'];
export const CONSONANTS = ['B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N', 'NG', 'P', 'R', 'S', 'SH', 'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH'];

/** 0 = weak, 1 = strong, 2 = medium. The numbering is ARPAbet's own. */
export type Stress = 0 | 1 | 2;

export interface SpokenSyllable {
  /** ARPAbet sounds separated by spaces, without stress numbers. */
  phones: string;
  stress: Stress;
}

/** Reduced vowels cannot carry stress, so a stressed one becomes its full form. */
const FULL_VOWELS: Record<string, string> = { AX: 'AH', AXR: 'ER' };

export const isVowel = (phone: string) => VOWELS.includes(phone);

/** Writes a syllable the way the engine reads it, such as "M AH1". */
export function syllableText({ phones, stress }: SpokenSyllable): string {
  return phones
    .split(' ')
    .map(phone => (isVowel(phone) ? ((stress && FULL_VOWELS[phone]) || phone) + stress : phone))
    .join(' ');
}

/** Explains what is wrong with a typed pronunciation, in words the page can show. */
export class PronunciationError extends Error {}

/** Splits a typed pronunciation into sounds, or throws a PronunciationError. */
export function parsePronunciation(typed: string): string[] {
  const tokens = typed.toUpperCase().split(/[\s\-.·,/|]+/).filter(Boolean);
  for (const token of tokens) {
    const phone = token.replace(/[012]$/, '');
    const isValid = isVowel(phone) || (CONSONANTS.includes(phone) && phone === token);
    if (!isValid) throw new PronunciationError(`“${token}” isn’t one of the sounds. Put a space between sounds.`);
  }
  if (!tokens.some(token => isVowel(token.replace(/\d/, '')))) {
    throw new PronunciationError('This needs at least one vowel, such as AH0.');
  }
  return tokens;
}
