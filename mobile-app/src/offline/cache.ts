import { useSyncExternalStore } from 'react';
import { Directory, File, Paths } from 'expo-file-system';

/**
 * The last good answer to every GET the app made, kept on the phone.
 *
 * Two jobs:
 *   1. Offline: when a read cannot reach the server, authedFetch answers it
 *      from here instead of failing, so every screen still opens.
 *   2. Speed: a screen can show what it showed last time the moment it opens
 *      (peekJson), then swap in the fresh answer when it arrives, instead of
 *      a spinner for the whole round trip.
 *
 * Stored as files, not AsyncStorage: Android caps AsyncStorage at a few MB in
 * total and refuses single values over ~2 MB, and an admin's full order list
 * can pass both.
 *
 * Every entry is filed under the signed-in user, so a phone handed from an
 * admin to a rider never shows the rider the admin's data. Logging out deletes
 * the lot (clearCache).
 */

const DIR = new Directory(Paths.document, 'offline-cache');
const MAX_FILES = 150;
const MAX_IN_MEMORY = 40;

interface Entry {
  key: string;
  savedAt: number;
  body: string;
}

let userId: number | null = null;
// Most recently used last, so the first key is the one to drop.
const memory = new Map<string, Entry>();

/** FNV-1a, run twice with different seeds, for a 16-hex-character file name. */
const hash = (text: string): string => {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
};

const keyFor = (url: string) => `${userId ?? 'guest'}|${url}`;
const fileFor = (key: string) => new File(DIR, `${hash(key)}.cache`);

const remember = (entry: Entry) => {
  memory.delete(entry.key);
  memory.set(entry.key, entry);
  while (memory.size > MAX_IN_MEMORY) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
};

/** Called by AuthContext whenever the signed-in user changes. */
export const setCacheUser = (id: number | null) => {
  if (id === userId) return;
  userId = id;
  memory.clear();
};

let trimScheduled = false;
/** Keep the folder from growing without end (every search makes an entry). */
const scheduleTrim = () => {
  if (trimScheduled) return;
  trimScheduled = true;
  setTimeout(() => {
    trimScheduled = false;
    try {
      if (!DIR.exists) return;
      const files = DIR.list().filter((f): f is File => f instanceof File);
      if (files.length <= MAX_FILES) return;
      files
        .map((f) => ({ f, t: f.modificationTime ?? 0 }))
        .sort((x, y) => x.t - y.t)
        .slice(0, files.length - MAX_FILES)
        .forEach(({ f }) => { try { f.delete(); } catch { /* already gone */ } });
    } catch {
      // Trimming is housekeeping; never let it break a request.
    }
  }, 5000);
};

/**
 * File layout: the key on line 1, the save time on line 2, then the body as it
 * came from the server. The key is checked on read, so two URLs whose names
 * hash alike can never be served for each other.
 */
export const saveCached = (url: string, body: string) => {
  const key = keyFor(url);
  const now = Date.now();
  // The rider list is polled every 10 seconds and is usually unchanged.
  // Rewriting the same few hundred KB each time is wasted work, so an
  // unchanged answer is written again at most every five minutes.
  const hot = memory.get(key);
  if (hot && hot.body === body && now - hot.savedAt < 5 * 60 * 1000) {
    return;
  }
  const entry: Entry = { key, savedAt: now, body };
  remember(entry);
  try {
    if (!DIR.exists) DIR.create({ intermediates: true, idempotent: true });
    fileFor(entry.key).write(`${entry.key}\n${entry.savedAt}\n${body}`);
  } catch {
    // A full disk only costs the offline copy; the screen already has its data.
  }
  scheduleTrim();
};

export const readCached = (url: string): Entry | null => {
  const key = keyFor(url);
  const hot = memory.get(key);
  if (hot) return hot;
  try {
    const file = fileFor(key);
    if (!file.exists) return null;
    const text = file.textSync();
    const first = text.indexOf('\n');
    const second = text.indexOf('\n', first + 1);
    if (first < 0 || second < 0 || text.slice(0, first) !== key) return null;
    const entry: Entry = {
      key,
      savedAt: Number(text.slice(first + 1, second)) || 0,
      body: text.slice(second + 1),
    };
    remember(entry);
    return entry;
  } catch {
    return null;
  }
};

/** The saved answer for this URL, parsed, or undefined if there is none. */
export const peekJson = <T = any>(url: string): T | undefined => {
  const entry = readCached(url);
  if (!entry) return undefined;
  try {
    return JSON.parse(entry.body) as T;
  } catch {
    return undefined;
  }
};

/** Forget everything. Called on logout. */
export const clearCache = () => {
  memory.clear();
  try {
    if (DIR.exists) DIR.delete();
  } catch {
    // Nothing more to do; the per-user keys still keep the next user apart.
  }
};

// ─── "Showing saved data" state, for the banner ──────────────────────────────

let savedDataSince: number | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/** A read was answered from the phone. `savedAt` is when that copy was made. */
export const noteServedFromCache = (savedAt: number) => {
  if (savedDataSince !== null && savedDataSince <= savedAt) return;
  savedDataSince = savedAt;
  emit();
};

/** A read reached the server, so what is on screen is live again. */
export const noteServedFromNetwork = () => {
  if (savedDataSince === null) return;
  savedDataSince = null;
  emit();
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

/** When the oldest saved copy on screen was made, or null when all is live. */
export const useSavedDataSince = () => useSyncExternalStore(subscribe, () => savedDataSince);
