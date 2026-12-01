/**
 * Registration draft, kept in this browser so closing the tab (or a crash, or a phone reload while switching to the
 * payment app) doesn't lose the team's progress. IndexedDB rather than localStorage because it can hold the
 * attached receipt File as-is.
 *
 * The password is deliberately never stored: browser storage is readable by anyone using the same computer
 * (college labs), so the captain re-types it after a restore.
 */
export type Draft = {
  v: 1;
  step: number;
  teamName: string;
  members: { fullName: string; email: string; phone: string; college: string; year: string }[];
  city: string;
  source: string;
  transactionId: string;
  receipt: File | null;
  consent: boolean;
  savedAt: number;
};

const DB = "acumen-register";
const STORE = "draft";
const KEY = "current";
/** Drafts older than this are dropped: by then the details are probably stale. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function loadDraft(): Promise<Draft | null> {
  try {
    const d = await run<Draft | undefined>("readonly", (s) => s.get(KEY));
    if (!d || d.v !== 1 || Date.now() - d.savedAt > MAX_AGE_MS) return null;
    return d;
  } catch {
    return null; // private mode / storage blocked: start fresh
  }
}

export async function saveDraft(d: Omit<Draft, "v" | "savedAt">): Promise<void> {
  try {
    await run("readwrite", (s) => s.put({ ...d, v: 1, savedAt: Date.now() }, KEY));
  } catch {
    /* storage blocked: the form still works, it just won't survive a reload */
  }
}

export async function clearDraft(): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(KEY));
  } catch {
    /* nothing to clear */
  }
}
