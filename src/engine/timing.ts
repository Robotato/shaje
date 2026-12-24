// Clock rates shared by the whole engine.

/** Everything runs at one rate, so playback and exported files contain the same samples. */
export const SAMPLE_RATE = 44100;

/** The voice changes once per frame. Curves cannot carry finer detail than this. */
export const FRAME_SECONDS = 0.01;
export const FRAME_SAMPLES = SAMPLE_RATE * FRAME_SECONDS;

/** Consonant noise is rendered at half rate, which is as high as its content reaches. */
export const NOISE_RATE = 22050;
