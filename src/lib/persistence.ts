import { VideoConfig, VideoProjectData } from '../types';

const DB_NAME = 'growthreel-studio';
const STORE_NAME = 'drafts';
const DRAFT_KEY = 'latest';

export interface SavedDraft {
  version: 1;
  savedAt: number;
  project: VideoProjectData;
  config: VideoConfig;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDraftToDb(project: VideoProjectData, config: VideoConfig): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const payload: SavedDraft = { version: 1, savedAt: Date.now(), project, config };
      tx.objectStore(STORE_NAME).put(payload, DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal: private browsing / quota limits
  }
}

export async function loadDraftFromDb(): Promise<SavedDraft | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    const res = await new Promise<SavedDraft | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => resolve((req.result as SavedDraft) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!res || res.version !== 1 || !res.project || !res.config) return null;
    return res;
  } catch {
    return null;
  }
}

export async function clearDraftFromDb(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export function exportProjectJsonFile(project: VideoProjectData, config: VideoConfig): void {
  const payload: SavedDraft = {
    version: 1,
    savedAt: Date.now(),
    project,
    config,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.username.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'project'}.growthreel.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function parseProjectJsonFile(file: File): Promise<SavedDraft | null> {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as Partial<SavedDraft>;
    if (!parsed || !parsed.project || !parsed.config) return null;
    if (!Array.isArray(parsed.project.milestones) || !Array.isArray(parsed.project.series)) {
      return null;
    }
    return {
      version: 1,
      savedAt: Number(parsed.savedAt) || Date.now(),
      project: parsed.project,
      config: parsed.config,
    };
  } catch {
    return null;
  }
}
