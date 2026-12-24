// Asks the worker for consonant noise, and remembers the last result for each node.
import type { ConsonantNoise } from '../engine/consonant-noise.ts';
import type { Plan } from '../engine/text-engine.ts';
import type { NodeId } from '../project/project.ts';
import type { NoiseReply, NoiseRequest } from './noise-worker.ts';

interface Job {
  nodeId: NodeId;
  plan: Plan;
  resolve(noise: ConsonantNoise | null): void;
  reject(error: Error): void;
}

export class NoiseRenderer {
  private readonly worker = new Worker(new URL('./noise-worker.ts', import.meta.url), { type: 'module' });
  private readonly cache = new Map<NodeId, { plan: Plan; noise: ConsonantNoise }>();
  private active: Job | null = null;
  private waiting: Job[] = [];

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<NoiseReply>) => this.finish(data);
    this.worker.onerror = event => this.finish({ error: event.message || 'The sound worker stopped.' });
  }

  /** The noise for a plan if it is already rendered. */
  cached(nodeId: NodeId, plan: Plan): ConsonantNoise | null {
    const entry = this.cache.get(nodeId);
    return entry?.plan === plan ? entry.noise : null;
  }

  /** Renders the noise for a plan. Gives null if a newer plan for the same node replaced it before it started. */
  render(nodeId: NodeId, plan: Plan): Promise<ConsonantNoise | null> {
    const cached = this.cached(nodeId, plan);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve, reject) => {
      this.waiting.filter(job => job.nodeId === nodeId).forEach(job => job.resolve(null));
      this.waiting = [...this.waiting.filter(job => job.nodeId !== nodeId), { nodeId, plan, resolve, reject }];
      this.startNext();
    });
  }

  private startNext(): void {
    if (this.active || !this.waiting.length) return;
    const job = this.waiting.shift()!;
    const cached = this.cached(job.nodeId, job.plan); // the job before this one may have been for the same plan
    if (cached) {
      job.resolve(cached);
      this.startNext();
      return;
    }
    this.active = job;
    const request: NoiseRequest = job.plan;
    this.worker.postMessage(request);
  }

  private finish(reply: NoiseReply): void {
    const job = this.active;
    if (!job) return;
    this.active = null;
    if ('noise' in reply) {
      this.cache.set(job.nodeId, { plan: job.plan, noise: reply.noise });
      job.resolve(reply.noise);
    } else {
      job.reject(new Error(reply.error));
    }
    this.startNext();
  }
}
