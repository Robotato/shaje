// The open project, its undo history, and who to tell when it changes.
import type { Project } from './project.ts';

const LONGEST_HISTORY = 200;

export class ProjectStore {
  private current: Project;
  private past: Project[] = [];
  /** What undo took back, most recent last. */
  private future: Project[] = [];
  private gesture: string | null = null;
  /** How things stood before the current gesture, so it can be called off. */
  private beforeGesture: { current: Project; past: Project[]; future: Project[] } | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(project: Project) {
    this.current = project;
  }

  // Arrow functions, so React can be handed these without losing `this`.
  readonly get = (): Project => this.current;
  readonly canUndo = (): boolean => this.past.length > 0;
  readonly canRedo = (): boolean => this.future.length > 0;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Changes the project. Changes that share a gesture name count as one step to undo, so dragging a slider does not
   * fill the history. Call endGesture when the drag ends.
   */
  change(change: (project: Project) => Project, gesture: string | null = null): void {
    const next = change(this.current);
    if (next === this.current) return;
    const continues = gesture !== null && gesture === this.gesture;
    if (!continues) {
      this.beforeGesture = { current: this.current, past: this.past, future: this.future };
      this.past = [...this.past.slice(1 - LONGEST_HISTORY), this.current];
    }
    this.future = []; // a new change starts a new history from here
    this.gesture = gesture;
    this.set(next);
  }

  readonly endGesture = (): void => {
    this.gesture = null;
  };

  /** Takes back the current gesture as if it had never started, so it leaves nothing to undo or redo. */
  readonly cancelGesture = (): void => {
    if (this.gesture === null || !this.beforeGesture) return;
    const { current, past, future } = this.beforeGesture;
    this.past = past;
    this.future = future;
    this.gesture = null;
    this.set(keepCounters(current, this.current));
  };

  readonly undo = (): void => {
    const previous = this.past.at(-1);
    if (!previous) return;
    this.past = this.past.slice(0, -1);
    this.future = [...this.future, this.current];
    this.gesture = null;
    this.set(keepCounters(previous, this.current));
  };

  readonly redo = (): void => {
    const next = this.future.at(-1);
    if (!next) return;
    this.future = this.future.slice(0, -1);
    this.past = [...this.past, this.current];
    this.gesture = null;
    this.set(keepCounters(next, this.current));
  };

  /** Replaces everything, such as when a file is opened. This cannot be undone. */
  open(project: Project): void {
    this.past = [];
    this.future = [];
    this.gesture = null;
    this.set(project);
  }

  private set(project: Project): void {
    this.current = project;
    for (const listener of this.listeners) listener();
  }
}

/** ID counters never go back, even when undoing, so an ID is never given to two different things. */
function keepCounters(restored: Project, latest: Project): Project {
  const nodes = Object.fromEntries(
    Object.entries(restored.nodes).map(([id, node]) => {
      const reached = latest.nodes[id]?.source.nextSyllableNumber ?? 0;
      if (reached <= node.source.nextSyllableNumber) return [id, node];
      return [id, { ...node, source: { ...node.source, nextSyllableNumber: reached } }];
    }),
  );
  return { ...restored, nodes, nextNodeNumber: Math.max(restored.nextNodeNumber, latest.nextNodeNumber) };
}
