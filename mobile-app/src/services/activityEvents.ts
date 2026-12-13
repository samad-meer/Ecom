import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { API_URL } from '../constants/config';
import { authedFetch, fetchWithDeadline } from './authService';
import { APP_INFO } from './clientInfo';
import { isOnline, subscribeOnline } from '../offline/network';

/**
 * What the app tells the office about how it is being used, for the admin's
 * activity log: what customers search for and look at, what they add to the
 * cart, and every crash or error someone runs into.
 *
 * Events wait in a small file on the phone and go to the server in batches
 * (POST /api/activities/events/). A file, written at once, because a crash
 * report has to be on disk before the app dies; it is sent on the next launch.
 * No signal: they wait, and go when the connection is back.
 *
 * Never throws. Nothing here may break the screen that reported it.
 */

type EventType = 'search' | 'product_view' | 'add_to_cart' | 'error';

interface AppEvent {
  type: EventType;
  /** When it happened. The server keeps this time for events sent late. */
  at: string;
  /** Who was signed in when it happened; null for nobody. */
  uid: number | null;
  [key: string]: unknown;
}

const EVENTS_URL = `${API_URL}/activities/events/`;
const MAX_QUEUE = 300;
const BATCH_SIZE = 30;
// Searches and views are gathered for a while and sent together; an error
// goes almost at once.
const SEND_DELAY_MS = 20000;
const ERROR_SEND_DELAY_MS = 2000;
const SEND_TIMEOUT_MS = 20000;
// One broken screen can throw on every render; report it once a minute, not
// hundreds of times.
const REPEAT_ERROR_WINDOW_MS = 60000;
// How many screens a crash report lists before the one it happened on.
const TRAIL_LENGTH = 8;

let queue: AppEvent[] | null = null;
let userId: number | null = null;
let currentScreen = '';
// The screens opened most recently, oldest first, ending with currentScreen.
let trail: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending: Promise<void> | null = null;
const recentErrors = new Map<string, number>();

const queueFile = (): File | null => {
  try {
    return new File(Paths.document, 'activity-events.json');
  } catch {
    return null;
  }
};

const load = (): AppEvent[] => {
  if (queue) return queue;
  queue = [];
  try {
    const file = queueFile();
    if (file?.exists) {
      const parsed = JSON.parse(file.textSync());
      if (Array.isArray(parsed)) queue = parsed;
    }
  } catch {
    // A damaged file only costs the events in it.
  }
  return queue;
};

const save = () => {
  try {
    queueFile()?.write(JSON.stringify(queue ?? []));
  } catch {
    // A full disk only costs the events.
  }
};

const push = (event: Omit<AppEvent, 'at' | 'uid'>) => {
  try {
    const q = load();
    q.push({ ...event, at: new Date().toISOString(), uid: userId } as AppEvent);
    // Over the cap, the oldest shopping event goes first: errors are worth more.
    while (q.length > MAX_QUEUE) {
      const i = q.findIndex((e) => e.type !== 'error');
      q.splice(i >= 0 ? i : 0, 1);
    }
    save();
    schedule(event.type === 'error' ? ERROR_SEND_DELAY_MS : SEND_DELAY_MS);
  } catch {
    // Reporting must never break the caller.
  }
};

const schedule = (delayMs: number) => {
  if (timer) {
    if (delayMs >= SEND_DELAY_MS) return;
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = null;
    flushEvents();
  }, delayMs);
};

type Outcome = 'sent' | 'drop' | 'keep';

const sendBatch = async (batch: AppEvent[], signedIn: boolean): Promise<Outcome> => {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      events: batch.map(({ uid, ...event }) => event),
      app: APP_INFO,
    }),
  };
  try {
    const res = signedIn
      ? await authedFetch(EVENTS_URL, init, SEND_TIMEOUT_MS)
      : await fetchWithDeadline(EVENTS_URL, init, SEND_TIMEOUT_MS);
    if (res.ok) return 'sent';
    // Busy, signed out mid-way, or a server fault: try again later.
    if (res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500) return 'keep';
    // Anything else the server will never accept; sending it again is pointless.
    return 'drop';
  } catch {
    return 'keep';
  }
};

const doFlush = async () => {
  if (!isOnline()) return;
  // This account's events go signed in; events from when nobody was signed in
  // go without, so they stay filed under "not signed in".
  const groups: (number | null)[] = userId === null ? [null] : [userId, null];
  for (const uid of groups) {
    for (let round = 0; round < 10; round++) {
      const batch = load().filter((e) => e.uid === uid).slice(0, BATCH_SIZE);
      if (batch.length === 0) break;
      const outcome = await sendBatch(batch, uid !== null);
      if (outcome === 'keep') return;
      queue = load().filter((e) => !batch.includes(e));
      save();
    }
  }
};

let again = false;

/**
 * Send what is waiting now. Safe to call often: one send runs at a time, and a
 * call made during a send gets one more pass afterwards, for anything that was
 * added meanwhile.
 */
export const flushEvents = (): Promise<void> => {
  if (sending) {
    again = true;
    return sending;
  }
  sending = (async () => {
    do {
      again = false;
      try {
        await doFlush();
      } catch {
        return;
      }
    } while (again);
  })().finally(() => { sending = null; });
  return sending;
};

/**
 * Called by AuthContext whenever the signed-in user changes. Events another
 * account left on this phone are dropped rather than sent under this one.
 */
export const setEventsUser = (id: number | null) => {
  if (id === userId) return;
  userId = id;
  if (id === null) return;
  try {
    const q = load();
    const kept = q.filter((e) => e.uid === null || e.uid === id);
    if (kept.length !== q.length) {
      queue = kept;
      save();
    }
  } catch {
    // ignore
  }
  flushEvents();
};

/**
 * Kept up to date by the navigator, so a crash report says where it happened
 * and which screens the person went through to get there.
 */
export const setCurrentScreen = (name?: string) => {
  if (!name || name === currentScreen) return;
  currentScreen = name;
  trail.push(name);
  if (trail.length > TRAIL_LENGTH + 1) trail = trail.slice(-(TRAIL_LENGTH + 1));
};

// ─── What gets reported ──────────────────────────────────────────────────────

/** A search the customer stopped typing on, with how many products matched. */
export const trackSearch = (query: string, results: number) => {
  const text = query.trim();
  if (text.length < 2) return;
  push({ type: 'search', query: text.slice(0, 100), results });
};

export const trackProductView = (productId: number) => {
  push({ type: 'product_view', product_id: productId });
};

export const trackAddToCart = (productId: number, quantity: number) => {
  push({ type: 'add_to_cart', product_id: productId, quantity });
};

type ErrorKind = 'render' | 'js' | 'sync';

/**
 * A crash or error the person ran into.
 *   render — a screen failed to draw (the "Something went wrong" page)
 *   js     — an error nothing caught; `fatal` when it closed the app
 *   sync   — a change saved offline that the server then refused
 */
export const reportAppError = (
  error: unknown,
  { kind, fatal = false, screen }: { kind: ErrorKind; fatal?: boolean; screen?: string },
) => {
  try {
    const err = error as { message?: unknown; stack?: unknown; name?: unknown } | null;
    const message = String(
      (err && typeof err === 'object' && err.message) || error || 'Unknown error',
    ).slice(0, 500);
    const where = screen || currentScreen;
    const key = `${kind}|${where}|${message}`;
    const now = Date.now();
    const last = recentErrors.get(key);
    if (last && now - last < REPEAT_ERROR_WINDOW_MS) return;
    recentErrors.set(key, now);
    if (recentErrors.size > 50) recentErrors.delete(recentErrors.keys().next().value as string);

    push({
      type: 'error',
      kind,
      fatal,
      message,
      screen: where,
      // How they got there. Not for a refused offline change: that was sent
      // in the background, whatever screen happened to be open.
      trail: kind === 'sync' ? undefined : trail.slice(0, -1),
      stack: typeof err?.stack === 'string' ? err.stack.slice(0, 3000) : undefined,
    });
  } catch {
    // ignore
  }
};

/**
 * Catch errors nothing else caught. A fatal one closes the app straight after,
 * so the report is written to the file before the original handler runs; it
 * leaves on the next launch.
 */
export const installGlobalErrorReporting = () => {
  const errorUtils = (globalThis as any).ErrorUtils;
  if (!errorUtils?.setGlobalHandler) return;
  const previous = errorUtils.getGlobalHandler?.();
  errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    reportAppError(error, { kind: 'js', fatal: !!isFatal });
    previous?.(error, isFatal);
  });
};

// Send when the connection comes back, when the app opens, and as it goes to
// the background (Android allows a few seconds then).
subscribeOnline((online) => { if (online) flushEvents(); });
AppState.addEventListener('change', (state) => {
  if (state === 'active' || state === 'background') flushEvents();
});
