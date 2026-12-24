// Plays the open line, and keeps the AudioWorklet up to date as it is edited.
import { curvesToFrames } from '../engine/curves.ts';
import { renderLine, type Performance } from '../engine/performer.ts';
import type { Speech } from '../engine/speech.ts';
import { SAMPLE_RATE } from '../engine/timing.ts';
import { utteranceOf, type LineNode, type NodeId } from '../project/project.ts';
import { curvesInOrder, speechOf } from '../project/utterance.ts';
import { NoiseRenderer } from './noise-renderer.ts';
import workletUrl from './voice-worklet.ts?worker&url';
import { WORKLET_NAME, type WorkletCommand, type WorkletReport } from './worklet-messages.ts';

export interface PlayerStatus {
  isPlaying: boolean;
  /** Rendering consonants. The page stays usable meanwhile. */
  isPreparing: boolean;
  /** Whether the line contains anything to say. */
  canPlay: boolean;
  problem: string | null;
}

export class Player {
  private status: PlayerStatus = { isPlaying: false, isPreparing: false, canPlay: false, problem: null };
  private readonly listeners = new Set<() => void>();
  private readonly noise = new NoiseRenderer();
  private audio: Promise<{ context: AudioContext; worklet: AudioWorkletNode }> | null = null;
  private worklet: AudioWorkletNode | null = null;

  private open: { id: NodeId; node: LineNode } | null = null;
  /** The line as last prepared, complete with noise. */
  private ready: { id: NodeId; node: LineNode; speech: Speech; line: Performance } | null = null;
  private loop = false;
  /** Where playback has reached, in seconds. Read this while drawing instead of subscribing to it. */
  position = 0;

  readonly getStatus = (): PlayerStatus => this.status;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(change: Partial<PlayerStatus>): void {
    this.status = { ...this.status, ...change };
    for (const listener of this.listeners) listener();
  }

  /** Call whenever the open line changes. */
  setLine(id: NodeId, node: LineNode): void {
    if (this.open?.id === id && this.open.node === node) return;
    this.open = { id, node };
    void this.prepare(id, node);
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.send({ type: 'loop', loop });
  }

  /** Must be called from a tap or key press, because browsers do not let pages start sound by themselves. */
  async play(): Promise<void> {
    if (!this.status.canPlay) return;
    this.position = 0;
    this.update({ isPlaying: true, problem: null });
    try {
      this.audio ??= this.startAudio();
      const { context } = await this.audio;
      await context.resume();
      if (this.status.isPlaying && !this.status.isPreparing) this.send({ type: 'play' });
    } catch (error) {
      console.error(error);
      this.audio = null;
      this.update({ isPlaying: false, problem: 'This browser couldn’t start the sound. Try updating it, or use another one.' });
    }
  }

  stop(): void {
    this.position = 0;
    this.send({ type: 'stop' });
    this.update({ isPlaying: false });
  }

  /** The open line as samples, exactly as it plays. */
  async render(): Promise<Float32Array | null> {
    if (!this.open) return null;
    const { id, node } = this.open;
    const speech = speechOf(utteranceOf(node));
    const noise = speech && (await this.noise.render(id, speech.plan));
    if (!speech || !noise) return null;
    return renderLine(this.performance(id, node, speech, noise), node.voice);
  }

  private performance(id: NodeId, node: LineNode, speech: Speech, noise: Performance['noise']): Performance {
    const curves = curvesToFrames(curvesInOrder(utteranceOf(node)), speech.times, speech.frames.length);
    return { nodeId: id, frames: speech.frames, curves, noise };
  }

  private async prepare(id: NodeId, node: LineNode): Promise<void> {
    let speech: Speech | null;
    try {
      speech = speechOf(utteranceOf(node));
    } catch (error) {
      console.error(error);
      this.fail('The voice couldn’t say that. Undo, or try different words.');
      return;
    }
    if (!speech) {
      this.ready = null;
      if (this.status.isPlaying) this.stop();
      this.update({ canPlay: false, isPreparing: false, problem: null });
      return;
    }

    const isSameSpeech = this.ready?.id === id && this.ready.speech === speech;
    if (isSameSpeech && this.ready) {
      // Only the voice or curves changed, so the change can be heard straight away.
      const { line } = this.ready;
      if (this.ready.node.voice !== node.voice) this.send({ type: 'voice', voice: node.voice });
      if (this.ready.node.edits !== node.edits) {
        line.curves = this.performance(id, node, speech, line.noise).curves;
        this.send({ type: 'curves', curves: line.curves });
      }
      this.ready = { ...this.ready, node };
      this.update({ canPlay: true, isPreparing: false, problem: null });
      return;
    }

    this.update({ canPlay: true, isPreparing: true, problem: null });
    try {
      const noise = await this.noise.render(id, speech.plan);
      const { open } = this;
      // Something newer is on its way. The node itself may have moved on, as long as it is still spoken the same way.
      if (!noise || open?.id !== id || speechOf(utteranceOf(open.node)) !== speech) return;
      if (this.ready?.speech === speech) return; // an earlier request for the same speech got here first
      this.ready = { id, node: open.node, speech, line: this.performance(id, open.node, speech, noise) };
      this.sendReady();
      this.update({ isPreparing: false });
      if (this.status.isPlaying) {
        this.position = 0;
        this.send({ type: 'play' });
      }
    } catch (error) {
      console.error(error);
      if (this.open?.node === node) this.fail('The sound couldn’t be prepared. Reload the page to try again.');
    }
  }

  private fail(problem: string): void {
    this.ready = null;
    if (this.status.isPlaying) this.stop();
    this.update({ canPlay: false, isPreparing: false, problem });
  }

  private async startAudio(): Promise<{ context: AudioContext; worklet: AudioWorkletNode }> {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    await context.audioWorklet.addModule(workletUrl);
    const worklet = new AudioWorkletNode(context, WORKLET_NAME, { numberOfInputs: 0, outputChannelCount: [1] });
    worklet.port.onmessage = ({ data }: MessageEvent<WorkletReport>) => {
      if (data.type === 'position') this.position = data.seconds;
      else if (this.status.isPlaying) {
        this.position = 0;
        this.update({ isPlaying: false });
      }
    };
    worklet.connect(context.destination);
    this.worklet = worklet;
    this.send({ type: 'loop', loop: this.loop });
    this.sendReady();
    return { context, worklet };
  }

  private sendReady(): void {
    if (!this.ready) return;
    this.send({ type: 'voice', voice: this.ready.node.voice });
    this.send({ type: 'line', line: this.ready.line });
  }

  private send(command: WorkletCommand): void {
    this.worklet?.port.postMessage(command);
  }
}
