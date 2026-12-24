// A project as it is held in memory and saved to disk. The two are the same shape, so nothing can be lost between them.
// All of it is read-only: changes make new objects, which is what makes undo simple.
import type { VoiceSettings } from '../engine/voice.ts';
import { manualEdits, type ManualCurves } from './effects.ts';
import { readLine } from './read-line.ts';
import type { Utterance, Word } from './utterance.ts';

/** Raise this when the format changes, and teach project-file.ts to upgrade older files. */
export const FORMAT_VERSION = 1;

export type NodeId = string;

export interface NodeVoice extends VoiceSettings {
  /** 1 = the engine's normal speed. Unlike the rest, changing it makes the engine read the line again. */
  speed: number;
}

export interface Source {
  /** What the game displays. The syllables are what is spoken, and the two may differ. */
  readonly text: string;
  readonly words: readonly Word[];
  readonly nextSyllableNumber: number;
}

export interface LineNode {
  readonly name: string;
  readonly character: string;
  readonly voice: Readonly<NodeVoice>;
  readonly source: Source;
  /** Effects, in order. Empty until stage 2. */
  readonly rack: readonly unknown[];
  readonly edits: ManualCurves;
  /** Nodes this one leads to, in the order they were added. */
  readonly links: readonly NodeId[];
  readonly selectedLink: NodeId | null;
}

export interface Project {
  readonly root: NodeId;
  readonly nextNodeNumber: number;
  readonly nodes: Readonly<Record<NodeId, LineNode>>;
}

export const DEFAULT_VOICE: NodeVoice = { size: 0.4, weight: 0.45, pitch: 175, melody: 1, speed: 0.85 };
export const DEFAULT_TEXT = 'I never said she stole my money.';

export const nodeIdFor = (number: number): NodeId => `n${String(number).padStart(4, '0')}`;

export function createNode(text: string): LineNode {
  return {
    name: '',
    character: '',
    voice: DEFAULT_VOICE,
    source: { text, ...readLine(text, 1) },
    rack: [],
    edits: {},
    links: [],
    selectedLink: null,
  };
}

export function createProject(text = DEFAULT_TEXT): Project {
  const root = nodeIdFor(1);
  return { root, nextNodeNumber: 2, nodes: { [root]: createNode(text) } };
}

/** Returns the project with one node changed. */
export function changeNode(project: Project, id: NodeId, change: (node: LineNode) => LineNode): Project {
  return { ...project, nodes: { ...project.nodes, [id]: change(project.nodes[id]) } };
}

/** Runs a node's source through its effects, giving the line as it will be performed. */
export function utteranceOf(node: LineNode): Utterance {
  const source: Utterance = { words: node.source.words, speed: node.voice.speed, curves: {} };
  return manualEdits.apply(source, node.edits);
}
