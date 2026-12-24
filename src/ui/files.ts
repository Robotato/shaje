// Opening and saving files. Only Chromium browsers can save over a file in place; the rest download a new copy.

/** The parts of the File System Access API we use. TypeScript does not include the pickers. */
declare global {
  interface Window {
    showOpenFilePicker?(options: PickerOptions): Promise<FileSystemFileHandle[]>;
    showSaveFilePicker?(options: PickerOptions & { suggestedName: string }): Promise<FileSystemFileHandle>;
  }
}
interface PickerOptions {
  types: { description: string; accept: Record<string, string[]> }[];
}
const PROJECT_FILES: PickerOptions = { types: [{ description: 'Shaje project', accept: { 'application/json': ['.json'] } }] };

export interface PickedFile {
  text: string;
  /** Lets the file be saved in place later. Null where the browser cannot. */
  handle: FileSystemFileHandle | null;
}

const wasCancelled = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/** Asks for a project file. Gives null if the user cancels. */
export async function pickFile(): Promise<PickedFile | null> {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker(PROJECT_FILES);
      return { text: await (await handle.getFile()).text(), handle };
    } catch (error) {
      if (wasCancelled(error)) return null;
      throw error;
    }
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) file.text().then(text => resolve({ text, handle: null }), reject);
      else resolve(null);
    };
    input.click();
  });
}

/** Saves over the given file if there is one, and otherwise asks where to save. */
export async function saveProjectFile(
  text: string,
  suggestedName: string,
  handle: FileSystemFileHandle | null,
): Promise<{ handle: FileSystemFileHandle | null } | 'cancelled'> {
  if (!window.showSaveFilePicker) {
    download(new Blob([text], { type: 'application/json' }), suggestedName);
    return { handle: null };
  }
  try {
    const target = handle ?? (await window.showSaveFilePicker({ ...PROJECT_FILES, suggestedName }));
    const writer = await target.createWritable();
    await writer.write(text);
    await writer.close();
    return { handle: target };
  } catch (error) {
    if (wasCancelled(error)) return 'cancelled';
    throw error;
  }
}

export function download(data: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Turns a line into a short file name, such as "i-never-said". */
export const fileNameFrom = (text: string, fallback: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || fallback;
