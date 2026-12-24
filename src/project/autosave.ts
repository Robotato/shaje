// Keeps the open project in this browser, so closing the tab loses nothing.
import type { ProjectStore } from './project-store.ts';
import { projectFromJson, projectToJson, type OpenedProject } from './project-file.ts';

const DATABASE = 'shaje';
const TABLE = 'autosave';
const KEY = 'open-project';
const SECONDS_BETWEEN_SAVES = 0.5;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withTable<T>(mode: IDBTransactionMode, use: (table: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(TABLE, mode);
      const request = use(transaction.objectStore(TABLE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** The project from last time, or null if there is none or it cannot be read. */
export async function loadAutosave(): Promise<OpenedProject | null> {
  try {
    const json = await withTable<unknown>('readonly', table => table.get(KEY));
    return typeof json === 'string' ? projectFromJson(json) : null;
  } catch (error) {
    console.warn('The autosave could not be loaded.', error);
    return null;
  }
}

/** Saves after every change, but not more than twice a second. Calls `onFailure` once if saving stops working. */
export function startAutosave(store: ProjectStore, onFailure: () => void): void {
  let timer: number | null = null;
  let hasFailed = false;
  const save = async () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    try {
      await withTable('readwrite', table => table.put(projectToJson(store.get()), KEY));
    } catch (error) {
      console.error(error);
      if (!hasFailed) onFailure();
      hasFailed = true;
    }
  };
  store.subscribe(() => {
    timer ??= window.setTimeout(save, SECONDS_BETWEEN_SAVES * 1000);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer !== null) void save();
  });
}
