// Projects as JSON files. Opening one checks everything in it, because files can be edited by hand or damaged.
import { dependencies } from '../../package.json';
import { parsePronunciation, type Stress } from '../engine/arpabet.ts';
import { CURVE_NAMES, type Curve, type SyllableCurves } from '../engine/curves.ts';
import type { Ending } from '../engine/speech.ts';
import type { ManualCurves } from './effects.ts';
import { FORMAT_VERSION, type LineNode, type NodeId, type NodeVoice, type Project, type Source } from './project.ts';
import type { Syllable, Word } from './utterance.ts';

const FORMAT_NAME = 'shaje-project';

/** The exact versions that make the sound. A different version could change how every line sounds. */
export const ENGINE_VERSIONS: Readonly<Record<string, string>> = {
  'klatt-lf-synth': dependencies['klatt-lf-synth'],
  'klatt-syn': dependencies['klatt-syn'],
};

/** Explains why a file could not be opened, in words the page can show. */
export class ProjectFileError extends Error {}

export function projectToJson(project: Project): string {
  return JSON.stringify({ format: FORMAT_NAME, formatVersion: FORMAT_VERSION, engines: ENGINE_VERSIONS, ...project }, null, 2) + '\n';
}

export interface OpenedProject {
  project: Project;
  /** Things the user should know, although the file opened. */
  warnings: string[];
}

/** Reads a project file, or throws a ProjectFileError. */
export function projectFromJson(json: string): OpenedProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ProjectFileError('This isn’t a Shaje project. The file is damaged, or it’s another kind of file.');
  }
  const file = asRecord(parsed, 'The file');
  if (file.format !== FORMAT_NAME) throw new ProjectFileError('This isn’t a Shaje project.');
  const version = asCount(file.formatVersion, 'The format version');
  if (version > FORMAT_VERSION) {
    throw new ProjectFileError('This project was made with a newer version of Shaje. Reload the page to update, then try again.');
  }
  return { project: readProject(file), warnings: engineWarnings(asRecord(file.engines, 'The engine versions')) };
}

function engineWarnings(saved: Record<string, unknown>): string[] {
  const changed = Object.entries(ENGINE_VERSIONS).filter(([name, version]) => saved[name] !== version);
  if (!changed.length) return [];
  const details = changed.map(([name, version]) => `${name} ${String(saved[name] ?? 'unknown')} is now ${version}`).join(', ');
  return [`This project was made with a different speech engine, so its lines may sound different (${details}).`];
}

// Each reader below returns only the fields it knows, checked. `where` names the place in error messages.

function readProject(file: Record<string, unknown>): Project {
  const nodes: Record<NodeId, LineNode> = {};
  for (const [id, value] of Object.entries(asRecord(file.nodes, 'The list of lines'))) nodes[id] = readNode(value, `Line ${id}`);
  const root = asText(file.root, 'The first line’s ID');
  if (!Object.hasOwn(nodes, root)) throw new ProjectFileError(`The first line, ${root}, is missing.`);
  for (const [id, node] of Object.entries(nodes)) {
    const missing = node.links.find(link => !Object.hasOwn(nodes, link));
    if (missing !== undefined) throw new ProjectFileError(`Line ${id} leads to ${missing}, which is missing.`);
  }
  return { root, nextNodeNumber: asCount(file.nextNodeNumber, 'The next line number'), nodes };
}

function readNode(value: unknown, where: string): LineNode {
  const node = asRecord(value, where);
  const links = asList(node.links, `${where}: links`).map(link => asText(link, `${where}: link`));
  const selectedLink = node.selectedLink === null ? null : asText(node.selectedLink, `${where}: selected link`);
  if (selectedLink !== null && !links.includes(selectedLink)) throw new ProjectFileError(`${where}: the selected link isn’t one of its links.`);
  return {
    name: asText(node.name, `${where}: name`),
    character: asText(node.character, `${where}: character`),
    voice: readVoice(node.voice, `${where}: voice`),
    source: readSource(node.source, `${where}: source`),
    rack: asList(node.rack, `${where}: effects`),
    edits: readManualCurves(node.edits, `${where}: curves`),
    links,
    selectedLink,
  };
}

/** The lowest and highest value of each voice setting. The sliders use these too. */
export const VOICE_RANGES: Record<keyof NodeVoice, readonly [low: number, high: number]> = {
  size: [0, 1],
  weight: [0, 1],
  pitch: [80, 300],
  melody: [0, 2],
  speed: [0.5, 1.6],
};

function readVoice(value: unknown, where: string): NodeVoice {
  const voice = asRecord(value, where);
  const read = (name: keyof NodeVoice) => asNumber(voice[name], `${where} ${name}`, ...VOICE_RANGES[name]);
  return { size: read('size'), weight: read('weight'), pitch: read('pitch'), melody: read('melody'), speed: read('speed') };
}

function readSource(value: unknown, where: string): Source {
  const source = asRecord(value, where);
  const words = asList(source.words, `${where}: words`).map((word, i) => readWord(word, `${where}, word ${i + 1}`));
  const ids = words.flatMap(word => word.syllables.map(syllable => syllable.id));
  if (new Set(ids).size !== ids.length) throw new ProjectFileError(`${where}: two syllables have the same ID.`);
  return {
    text: asText(source.text, `${where}: text`),
    words,
    nextSyllableNumber: asCount(source.nextSyllableNumber, `${where}: next syllable number`),
  };
}

const ENDINGS: readonly Ending[] = ['none', 'continuing', 'falling', 'rising'];
const STRESSES: readonly Stress[] = [0, 1, 2];
export const LENGTH_RANGE = [0.5, 2.5] as const;
export const LONGEST_SILENCE_MS = 10_000;

function readWord(value: unknown, where: string): Word {
  const word = asRecord(value, where);
  return {
    text: asText(word.text, `${where}: text`),
    ending: asOneOf(word.ending, ENDINGS, `${where}: ending`),
    setByUser: asList(word.setByUser, `${where}: setByUser`).map(item => asOneOf(item, ['pronunciation', 'ending'] as const, `${where}: setByUser`)),
    syllables: asList(word.syllables, `${where}: syllables`).map((syllable, i) => readSyllable(syllable, `${where}, syllable ${i + 1}`)),
  };
}

function readSyllable(value: unknown, where: string): Syllable {
  const syllable = asRecord(value, where);
  const phones = asText(syllable.phones, `${where}: phones`);
  try {
    parsePronunciation(phones);
  } catch (error) {
    throw new ProjectFileError(`${where}: ${(error as Error).message}`);
  }
  return {
    id: asText(syllable.id, `${where}: ID`),
    phones,
    stress: asOneOf(syllable.stress, STRESSES, `${where}: stress`),
    length: asNumber(syllable.length, `${where}: length`, ...LENGTH_RANGE),
    silenceAfter: syllable.silenceAfter === null ? null : asNumber(syllable.silenceAfter, `${where}: silence`, 0, LONGEST_SILENCE_MS),
    setByUser: asList(syllable.setByUser, `${where}: setByUser`).map(item => asOneOf(item, ['stress'] as const, `${where}: setByUser`)),
  };
}

function readManualCurves(value: unknown, where: string): ManualCurves {
  const edits: Record<string, SyllableCurves> = {};
  for (const [id, curves] of Object.entries(asRecord(value, where))) {
    const read: Partial<Record<(typeof CURVE_NAMES)[number], Curve>> = {};
    for (const [name, curve] of Object.entries(asRecord(curves, `${where} on ${id}`))) {
      read[asOneOf(name, CURVE_NAMES, `${where} on ${id}`)] = readCurvePoints(curve, `${where} on ${id}: ${name}`);
    }
    edits[id] = read;
  }
  return edits;
}

function readCurvePoints(value: unknown, where: string): Curve {
  const points = asList(value, where).map(point => {
    const pair = asList(point, where);
    if (pair.length !== 2) throw new ProjectFileError(`${where}: each point needs a position and an offset.`);
    return [asNumber(pair[0], where, 0, 1), asNumber(pair[1], where)] as const;
  });
  if (points.some((point, i) => i > 0 && point[0] <= points[i - 1][0])) throw new ProjectFileError(`${where}: the points are out of order.`);
  return points;
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ProjectFileError(`${where} is missing or damaged.`);
  return value as Record<string, unknown>;
}
function asList(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new ProjectFileError(`${where} should be a list.`);
  return value;
}
function asText(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new ProjectFileError(`${where} should be text.`);
  return value;
}
function asNumber(value: unknown, where: string, low = -Infinity, high = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ProjectFileError(`${where} should be a number.`);
  if (value < low || value > high) throw new ProjectFileError(`${where} should be between ${low} and ${high}.`);
  return value;
}
function asCount(value: unknown, where: string): number {
  const count = asNumber(value, where, 1);
  if (!Number.isInteger(count)) throw new ProjectFileError(`${where} should be a whole number.`);
  return count;
}
function asOneOf<T>(value: unknown, allowed: readonly T[], where: string): T {
  if (!allowed.includes(value as T)) throw new ProjectFileError(`${where} has a value Shaje doesn’t know: ${String(value)}.`);
  return value as T;
}
