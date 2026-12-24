// The parts of the AudioWorklet's global scope that we use. TypeScript does not include them.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
