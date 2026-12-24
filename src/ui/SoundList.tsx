import { CONSONANTS, VOWELS } from '../engine/arpabet.ts';

/** A word containing each sound whose code does not explain itself. */
const EXAMPLES: Record<string, string> = {
  AA: 'father', AE: 'cat', AH: 'cup', AO: 'saw', AW: 'cow', AX: 'about', AXR: 'butter', AY: 'my', EH: 'bed', ER: 'bird', EY: 'say',
  IH: 'sit', IY: 'see', OW: 'go', OY: 'boy', UH: 'book', UW: 'too',
  CH: 'chin', DH: 'this', HH: 'hat', JH: 'jam', NG: 'sing', SH: 'she', TH: 'thin', Y: 'yes', ZH: 'vision',
};

/** What can be typed in a pronunciation. */
export function SoundList() {
  return (
    <details className="sound-list">
      <summary>Sounds you can use</summary>
      <p>
        These are ARPAbet codes. Put a space between them, and a number after each vowel for its stress: 0 is weak, 1 is strong and 2 is medium.
        “Money” is <span className="sounds">M AH1 N IY0</span>.
      </p>
      {[['Vowels', VOWELS] as const, ['Consonants', CONSONANTS] as const].map(([name, sounds]) => (
        <section key={name}>
          <h3>{name}</h3>
          <dl>
            {sounds.map(sound => (
              <div key={sound}>
                <dt className="sounds">{sound}</dt>
                <dd>{EXAMPLES[sound] ?? 'as spelled'}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </details>
  );
}
