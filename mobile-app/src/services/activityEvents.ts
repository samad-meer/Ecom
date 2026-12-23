import { Alert, AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { API_URL } from '../constants/config';
import { authedFetch, fetchWithDeadline } from './authService';
import { APP_INFO } from './clientInfo';
import { isOnline, subscribeOnline } from '../offline/network';
import {
  recentFailure, RequestProblem, subscribeRequestProblems, subscribeServerBack,
} from './requestProblems';

/**
 * What the app tells the office about how it is being used, for the admin's
 * activity log: what customers search for and look at, what they add to the
 * cart, which screens they open, every crash or error someone runs into, the
 * failures they were shown, and the requests that never reached the server.
 *
 * Events wait in a small file on the phone and go to the server in batches
 * (POST /api/activities/events/). A file, written at once, because a crash
 * report has to be on disk before the app dies; it is sent on the next launch.
 * No signal: they wait, and go when the connection is back.
 *
 * Never throws. Nothing here may break the screen that reported it.
 */

type EventType = 'search' | 'product_view' | 'add_to_cart' | 'screen_view' | 'network' | 'error';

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
// A screen opened again soon after is the same visit: back and forth between
// a list and its items should not fill the log.
const SCREEN_REPEAT_MS = 2 * 60000;
// The same request failing the same way is reported once in five minutes, and
// a bad spell sends at most a handful of reports, however much the app tried.
const NETWORK_REPEAT_MS = 5 * 60000;
const NETWORK_WINDOW_MS = 10 * 60000;
const NETWORK_MAX_PER_WINDOW = 20;
// A shorter spell without signal is ordinary life on a phone, not news.
const OFFLINE_WORTH_REPORTING_S = 60;
// A message box this soon after a failed request is taken to be about it.
const RECENT_FAILURE_MS = 15000;
// Over the cap, the least telling events go first; errors are kept longest.
const WORTH: Record<EventType, number> = {
  screen_view: 0, search: 1, product_view: 1, add_to_cart: 1, network: 2, error: 3,
};

let queue: AppEvent[] | null = null;
let userId: number | null = null;
let currentScreen = '';
// The screens opened most recently, oldest first, ending with currentScreen.
let trail: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending: Promise<void> | null = null;
const recentErrors = new Map<string, number>();
const screensSeen = new Map<string, number>();
const recentNetwork = new Map<string, number>();
let networkReports: number[] = [];
// The spell without signal now going on, if there is one.
let offline: { since: number; failed: number; screen: string } | null = null;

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

const push = (event: Omit<AppEvent, 'at' | 'uid'>, at = new Date().toISOString()) => {
  try {
    const q = load();
    q.push({ ...event, at, uid: userId } as AppEvent);
    while (q.length > MAX_QUEUE) {
      // The oldest of the least telling kind.
      let drop = 0;
      for (let i = 1; i < q.length; i++) {
        if ((WORTH[q[i].type] ?? 0) < (WORTH[q[drop].type] ?? 0)) drop = i;
      }
      q.splice(drop, 1);
    }
    save();
    const urgent = event.type === 'error' || event.type === 'network';
    schedule(urgent ? ERROR_SEND_DELAY_MS : SEND_DELAY_MS);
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
  // A new person's first visit to each screen counts, even straight after.
  screensSeen.clear();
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
 * and which screens the person went through to get there. Each screen opened
 * is also reported, so the office can see how far people get: to the cart and
 * no further, for instance.
 */
export const setCurrentScreen = (name?: string) => {
  if (!name || name === currentScreen) return;
  const from = currentScreen;
  currentScreen = name;
  trail.push(name);
  if (trail.length > TRAIL_LENGTH + 1) trail = trail.slice(-(TRAIL_LENGTH + 1));
  trackScreen(name, from);
};

const trackScreen = (screen: string, from: string) => {
  try {
    const now = Date.now();
    const last = screensSeen.get(screen);
    if (last && now - last < SCREEN_REPEAT_MS) return;
    screensSeen.set(screen, now);
    push({ type: 'screen_view', screen: screen.slice(0, 60), from: from ? from.slice(0, 60) : undefined });
  } catch {
    // ignore
  }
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

type ErrorKind = 'render' | 'js' | 'sync' | 'alert' | 'screen_error' | 'web_page';

interface ErrorContext {
  kind: ErrorKind;
  fatal?: boolean;
  screen?: string;
  /** The request it was about: "POST /auth/login/". */
  request?: string;
  /** The status that request was answered with. */
  status?: number;
}

/**
 * A crash or error the person ran into.
 *   render       — a screen failed to draw (the "Something went wrong" page)
 *   js           — an error nothing caught; `fatal` when it closed the app
 *   sync         — a change saved offline that the server then refused
 *   alert        — a message box telling them something failed
 *   screen_error — a screen showing an error where its content should be
 *   web_page     — the server sent a web page instead of an answer
 */
export const reportAppError = (
  error: unknown,
  { kind, fatal = false, screen, request, status }: ErrorContext,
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
      request: request || undefined,
      status: status || undefined,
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

// ─── Failures the person was shown ───────────────────────────────────────────

// Words a message box uses when something went wrong, in English and in the
// app's Urdu ("ناکام" failed, "خرابی" error). Plain notices ("Saved", "Added
// to cart") do not match.
const FAILURE_WORDS = /\b(error|fail\w*|could ?not|couldn'?t|cannot|can'?t|unable|not (saved|sent|found|allowed)|went wrong|expired|unavailable|too large|denied|refused|timed? ?out|no internet|offline)\b|ناکام|خرابی/i;

const textOf = (part: unknown) => (typeof part === 'string' ? part.trim() : '');

/**
 * A failure put in front of the person: a message box, or an error shown in
 * place of a screen's content. With the request that failed just before it,
 * when one did, so "Login Failed" comes with "POST /auth/login/, 503".
 *
 * Not while the phone is offline: everything fails then, and the spell without
 * signal is reported once, when it ends.
 */
export const reportShownError = (title: unknown, message: unknown, kind: 'alert' | 'screen_error') => {
  try {
    if (!isOnline()) return;
    const text = [textOf(title), textOf(message)].filter(Boolean).join(': ');
    if (!text) return;
    if (kind === 'alert' && !FAILURE_WORDS.test(text)) return;
    const failure = recentFailure(RECENT_FAILURE_MS);
    // A box about a refusal (a wrong password, a full slot): the server
    // logged that itself, with its reason.
    if (kind === 'alert' && failure?.status && failure.status >= 400 && failure.status < 500) return;
    reportAppError(text, { kind, request: failure?.request, status: failure?.status });
  } catch {
    // ignore
  }
};

/** A box with a Cancel or a destructive button is a question, not a failure. */
const isQuestion = (buttons: unknown) =>
  Array.isArray(buttons)
  && buttons.some((b) => b && typeof b === 'object' && (b.style === 'cancel' || b.style === 'destructive'));

/**
 * Report every failure message box, from wherever it is shown. Done once on
 * Alert.alert itself rather than at each of the app's hundred-odd message
 * boxes: one place, and no screen can forget.
 */
export const installAlertReporting = () => {
  const original = Alert?.alert as ((...args: unknown[]) => void) & { reportsToLog?: boolean };
  if (typeof original !== 'function' || original.reportsToLog) return;
  const reporting = (title?: unknown, message?: unknown, buttons?: unknown, ...rest: unknown[]) => {
    if (!isQuestion(buttons)) reportShownError(title, message, 'alert');
    return original.call(Alert, title, message, buttons, ...rest);
  };
  (reporting as typeof original).reportsToLog = true;
  Alert.alert = reporting as typeof Alert.alert;
};

// ─── Requests that never reached the server ──────────────────────────────────

const onRequestProblem = (problem: RequestProblem) => {
  // No signal: counted, and reported once for the whole spell when it ends.
  if (!isOnline()) {
    if (offline) offline.failed += 1;
    return;
  }
  const now = Date.now();
  const key = `${problem.kind}|${problem.request}`;
  const last = recentNetwork.get(key);
  if (last && now - last < NETWORK_REPEAT_MS) return;
  networkReports = networkReports.filter((t) => now - t < NETWORK_WINDOW_MS);
  if (networkReports.length >= NETWORK_MAX_PER_WINDOW) return;
  recentNetwork.set(key, now);
  networkReports.push(now);
  if (recentNetwork.size > 100) recentNetwork.delete(recentNetwork.keys().next().value as string);

  if (problem.kind === 'web_page') {
    reportAppError(problem.message || 'Web page instead of an answer', {
      kind: 'web_page', request: problem.request, status: problem.status,
    });
    return;
  }
  push({
    type: 'network',
    kind: problem.kind,
    request: problem.request,
    message: problem.message,
    seconds: problem.seconds,
    screen: currentScreen,
  });
};

const offlineStarted = () => {
  if (!offline) offline = { since: Date.now(), failed: 0, screen: currentScreen };
};

/** The spell without signal is over: one report for it, if it was long enough to matter. */
const offlineEnded = () => {
  if (!offline) return;
  const { since, failed, screen } = offline;
  offline = null;
  const seconds = Math.round((Date.now() - since) / 1000);
  if (seconds < OFFLINE_WORTH_REPORTING_S) return;
  // Dated when it began, so the log shows it where it happened.
  push({ type: 'network', kind: 'offline', seconds, failed: failed || undefined, screen }, new Date(since).toISOString());
};

if (!isOnline()) offlineStarted();
subscribeRequestProblems(onRequestProblem);

// Send when the connection comes back, when the server answers again after
// failing, when the app opens, and as it goes to the background (Android
// allows a few seconds then).
subscribeOnline((online) => {
  if (!online) {
    offlineStarted();
    return;
  }
  offlineEnded();
  flushEvents();
});
subscribeServerBack(() => { flushEvents(); });
AppState.addEventListener('change', (state) => {
  if (state === 'active' || state === 'background') flushEvents();
});
