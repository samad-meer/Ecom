import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { authedFetch } from '../services/authService';
import { reportAppError } from '../services/activityEvents';
import { isNetworkError, isOnline, subscribeOnline } from './network';

/**
 * Writes that are waiting to reach the server.
 *
 * Every order, delivery, payment and plant record the app saves goes through
 * here, online or not:
 *
 *   1. It is written to the phone first (AsyncStorage), so closing the app,
 *      a crash or a flat battery cannot lose it.
 *   2. Then it is sent. Online, that happens straight away and the screen
 *      gets the server's answer as before. Offline, the screen is told it was
 *      saved on the phone, and it is sent when the signal comes back.
 *
 * Sending is strictly oldest first, one at a time. That matters when the same
 * order is changed twice: the second change must not overtake the first.
 *
 * Each write has its own random id, sent as the Idempotency-Key header on every
 * attempt. The server remembers it (core/idempotency.py), so a write whose
 * answer was lost on the way back is not saved twice when it is sent again.
 *
 * A write the server refuses (400, 403, 404 …) will never succeed by trying
 * again: it is marked failed and shown to the user with the server's reason,
 * to send again or discard. Anything else (no signal, timeouts, 5xx, an expired
 * login) leaves it waiting.
 */

export type OutboxKind =
  | 'customer-order'      // POST   /orders/
  | 'rider-delivery'      // PATCH  /orders/delivery/orders/:id/
  | 'admin-order-create'  // POST   /orders/admin/
  | 'admin-order-update'  // PATCH  /orders/admin/:id/
  | 'payment'             // POST   /ledger/payments/
  | 'plant-record';       // POST   /plant/records/

export interface OutboxItem {
  /** Also the Idempotency-Key. */
  id: string;
  userId: number | null;
  kind: OutboxKind;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  body: unknown;
  /** One line for people: "Order #512 delivered, cash PKR 900". */
  label: string;
  createdAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  /** The server's reason, once it has refused the write. */
  error?: string;
  /** The order (or customer) this write is about. */
  refId?: number;
  /** What lists show for this write until the server has it. */
  preview?: any;
}

export type WriteSpec = Pick<OutboxItem, 'kind' | 'method' | 'url' | 'body' | 'label' | 'refId' | 'preview'>;

export type WriteResult<T> =
  | { queued: false; data: T }
  | { queued: true; item: OutboxItem };

const STORAGE_KEY = 'offline_outbox_v1';

/** Wait this long for the server before telling the screen "saved on the phone". */
const ANSWER_WAIT_MS = 15000;
/** Per attempt. Generous: a slow answer is better than a needless resend. */
const SEND_TIMEOUT_MS = 30000;
/** The server forgets ids after 7 days; never resend an attempted write that old. */
const MAX_RESEND_AGE_MS = 6 * 24 * 60 * 60 * 1000;

let items: OutboxItem[] = [];
let currentUserId: number | null = null;
let loaded: Promise<void> | null = null;

// ─── Change notification ─────────────────────────────────────────────────────

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

/** Told when a write reaches the server, with the server's answer. */
const syncedListeners = new Set<(item: OutboxItem, data: unknown) => void>();
export const onWriteSynced = (fn: (item: OutboxItem, data: unknown) => void) => {
  syncedListeners.add(fn);
  return () => { syncedListeners.delete(fn); };
};

// ─── Storage ─────────────────────────────────────────────────────────────────

const load = () => {
  if (!loaded) {
    loaded = AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) items = parsed;
      })
      .catch(() => { /* unreadable: start empty rather than crash */ })
      .finally(emit);
  }
  return loaded;
};

let saving: Promise<void> = Promise.resolve();
/** Saves are chained so an older list can never land after a newer one. */
const persist = () => {
  const snapshot = JSON.stringify(items);
  saving = saving
    .then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot))
    .catch(() => { /* retried on the next change */ });
  return saving;
};

const replace = (next: OutboxItem[]) => {
  items = next;
  emit();
  return persist();
};

const update = (id: string, patch: Partial<OutboxItem>) =>
  replace(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));

const removeItem = (id: string) => replace(items.filter((it) => it.id !== id));

// ─── Sending ─────────────────────────────────────────────────────────────────

const readError = async (res: Response): Promise<string> => {
  let text = '';
  try { text = await res.text(); } catch { /* empty */ }
  if (!text || /^\s*<(!doctype|html)/i.test(text)) return `The server refused this (error ${res.status}).`;
  try {
    const data = JSON.parse(text);
    if (typeof data === 'string') return data;
    if (data?.error) return String(data.error);
    if (data?.detail) return String(data.detail);
    const first = Object.values(data ?? {})[0];
    if (Array.isArray(first)) return String(first[0]);
    if (typeof first === 'string') return first;
  } catch { /* not JSON */ }
  return text.slice(0, 300);
};

/** Answers that mean "try again later", not "no". */
const isTemporary = (status: number) =>
  status === 401 || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;

/** Results for writes a screen is waiting on, by id. */
const waiting = new Map<string, (r: { ok: true; data: unknown } | { ok: false; error: string }) => void>();

type Step = 'next' | 'stop';

const send = async (item: OutboxItem): Promise<Step> => {
  if (item.attempts > 0 && Date.now() - item.createdAt > MAX_RESEND_AGE_MS) {
    await update(item.id, {
      status: 'failed',
      error: 'This was saved on the phone more than 6 days ago and never confirmed. Check with the office whether it arrived before sending it again.',
    });
    reportAppError(`${item.label}: not confirmed after 6 days`, { kind: 'sync' });
    return 'next';
  }

  await update(item.id, { attempts: item.attempts + 1 });
  let res: Response;
  try {
    res = await authedFetch(item.url, {
      method: item.method,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': item.id },
      body: item.body === undefined ? undefined : JSON.stringify(item.body),
    }, SEND_TIMEOUT_MS);
  } catch (error) {
    // No answer. It may or may not have arrived; the key makes resending safe.
    if (!isNetworkError(error)) console.warn('Outbox send failed:', error);
    return 'stop';
  }

  if (res.ok) {
    let data: unknown = null;
    try { data = res.status === 204 ? null : await res.json(); } catch { /* empty body */ }
    // Listeners first: a list folds the server's answer in during the same
    // render that drops the "waiting" overlay, so the row never flicks back.
    waiting.get(item.id)?.({ ok: true, data });
    syncedListeners.forEach((fn) => { try { fn(item, data); } catch { /* ignore */ } });
    await removeItem(item.id);
    return 'next';
  }

  if (isTemporary(res.status)) return 'stop';

  const error = await readError(res);
  const waiter = waiting.get(item.id);
  if (waiter) {
    // Someone is looking at the screen that made this write: give them the
    // reason there, as before, and drop it so they can correct and resubmit.
    await removeItem(item.id);
    waiter({ ok: false, error });
  } else {
    await update(item.id, { status: 'failed', error });
    reportAppError(`${item.label}: ${error}`, { kind: 'sync' });
  }
  return 'next';
};

let flushing: Promise<void> | null = null;
let failuresInARow = 0;

const doFlush = async () => {
  await load();
  // Oldest first. A snapshot, so writes added meanwhile wait for the next run.
  const queue = items.filter((it) => it.status === 'pending' && it.userId === currentUserId);
  for (const item of queue) {
    if (!items.some((it) => it.id === item.id && it.status === 'pending')) continue;
    const step = await send(items.find((it) => it.id === item.id)!);
    if (step === 'stop') {
      failuresInARow += 1;
      return;
    }
  }
  failuresInARow = 0;
};

/** Send everything waiting, oldest first. Only one run at a time. */
export const flushOutbox = (): Promise<void> => {
  if (!currentUserId) return Promise.resolve();
  if (!flushing) {
    flushing = doFlush()
      .catch((e) => console.warn('Outbox flush error:', e))
      .finally(() => {
        flushing = null;
        scheduleRetry();
      });
  }
  return flushing;
};

let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** While anything is waiting, try again: 15 s, 30 s, 1 min, then every 2 min. */
const scheduleRetry = () => {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (!pendingForCurrentUser().length) return;
  const delay = Math.min(15000 * 2 ** Math.max(0, failuresInARow - 1), 120000);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (isOnline()) void flushOutbox();
    else scheduleRetry();
  }, delay);
};

// ─── Public API ──────────────────────────────────────────────────────────────

const pendingForCurrentUser = () =>
  items.filter((it) => it.status === 'pending' && it.userId === currentUserId);

/**
 * Save a write and send it.
 *
 * Resolves with the server's answer when it arrives within a few seconds, or
 * `{ queued: true }` when it is saved on the phone to be sent later. Throws
 * when the server refuses it, exactly as a direct request would.
 */
export async function submitWrite<T = unknown>(spec: WriteSpec): Promise<WriteResult<T>> {
  await load();
  const item: OutboxItem = {
    ...spec,
    id: Crypto.randomUUID(),
    userId: currentUserId,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  };
  await replace([...items, item]);

  if (!isOnline()) {
    scheduleRetry();
    return { queued: true, item };
  }

  const answer = new Promise<{ ok: true; data: unknown } | { ok: false; error: string }>((resolve) => {
    waiting.set(item.id, resolve);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ANSWER_WAIT_MS); });
  const stillPending = () => items.some((it) => it.id === item.id && it.status === 'pending');
  // A run already under way took its list before this write was added, so it
  // may finish without it; then one more run sends it, unless that run had to
  // stop (no signal, server down), in which case it waits like the rest.
  const attempts = (async () => {
    await flushOutbox();
    if (failuresInARow === 0 && stillPending()) await flushOutbox();
    return null;
  })();

  const result = await Promise.race([answer, timeout, attempts]);
  clearTimeout(timer);
  waiting.delete(item.id);
  if (!result) return { queued: true, item };
  if (!result.ok) throw new Error(result.error);
  return { queued: false, data: result.data as T };
}

/** Try a failed write again. */
export const retryWrite = async (id: string) => {
  await update(id, { status: 'pending', error: undefined });
  void flushOutbox();
};

/** Throw a waiting or failed write away. */
export const discardWrite = (id: string) => removeItem(id);

/** Called by AuthContext whenever the signed-in user changes. */
export const setOutboxUser = (id: number | null) => {
  currentUserId = id;
  emit();
  if (id) void load().then(() => { if (isOnline()) void flushOutbox(); });
};

/**
 * Send waiting writes from a background task: the rider's location service,
 * which keeps running with the app closed. That can be a fresh JS context in
 * which nobody has signed in yet, so the user is read from storage. Signed
 * out (no stored user) means nothing is sent.
 */
export const flushOutboxFromBackground = async () => {
  if (!currentUserId) {
    try {
      const raw = await AsyncStorage.getItem('auth_user');
      const id = raw ? JSON.parse(raw)?.id : null;
      if (!id) return;
      currentUserId = id;
    } catch {
      return;
    }
  }
  await load();
  if (!isOnline() || !pendingForCurrentUser().length) return;
  await flushOutbox();
};

/** How many writes of the signed-in user have not reached the server. */
export const countUnsent = async () => {
  await load();
  return items.filter((it) => it.userId === currentUserId).length;
};

let snapshotSource: OutboxItem[] | null = null;
let snapshotFor: number | null = null;
let snapshot: OutboxItem[] = [];
/** The signed-in user's waiting and failed writes, oldest first. */
const getSnapshot = () => {
  if (snapshotSource !== items || snapshotFor !== currentUserId) {
    snapshotSource = items;
    snapshotFor = currentUserId;
    snapshot = items.filter((it) => it.userId === currentUserId);
  }
  return snapshot;
};

export const getOutboxItems = () => getSnapshot();
export const useOutbox = () => useSyncExternalStore(subscribe, getSnapshot);
export const subscribeOutbox = subscribe;

// ─── Triggers ────────────────────────────────────────────────────────────────

void load();

// Signal back: send what was saved while it was gone.
subscribeOnline((online) => { if (online) void flushOutbox(); });

// Back in the app: the phone may have come online while it was in the background.
AppState.addEventListener('change', (state) => {
  if (state === 'active' && isOnline()) void flushOutbox();
});
