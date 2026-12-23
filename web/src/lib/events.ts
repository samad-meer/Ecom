"use client";

import { API_URL } from "./constants";
import { freshAccessToken, tokenStore } from "./api/client";
import {
  recentFailure,
  subscribeRequestProblems,
  subscribeServerBack,
  type RecentFailure,
  type RequestProblem,
} from "./requestProblems";

/**
 * What the website tells the office about how it is used, for the admin's
 * activity log: shop searches, product views, add-to-cart, the pages people
 * open, the errors they run into or are shown, and the requests that never
 * reached the server.
 *
 * Reports wait in this browser (localStorage) and go to /activities/events/ in
 * batches. When they cannot be sent (no connection, the server down) they wait
 * and go once it answers again, or on the next visit. Nothing here ever signs
 * anyone out or interrupts the page.
 */

type WebEvent = Record<string, unknown> & {
  type: string;
  at: string;
  /** Who was signed in when it happened; null for nobody. Not sent. */
  uid: number | null;
};

const STORE_KEY = "ecom_activity_events";
const EVENTS_URL = `${API_URL}/activities/events/`;
const SEND_DELAY_MS = 5000;
const URGENT_DELAY_MS = 1000;
const MAX_WAITING = 200;
const BATCH_SIZE = 30;
const REPEAT_ERROR_WINDOW_MS = 60000;
// How many pages an error report lists before the one it happened on.
const TRAIL_LENGTH = 8;
// A page opened again soon after is the same visit.
const PAGE_REPEAT_MS = 2 * 60000;
// The same request failing the same way is reported once in five minutes, and
// a bad spell sends at most a handful of reports.
const NETWORK_REPEAT_MS = 5 * 60000;
const NETWORK_WINDOW_MS = 10 * 60000;
const NETWORK_MAX_PER_WINDOW = 20;
// A shorter spell without a connection is not news.
const OFFLINE_WORTH_REPORTING_S = 60;
// An error pop-up this soon after a failed request is taken to be about it.
const RECENT_FAILURE_MS = 15000;
// Over the cap, the least telling events go first; errors are kept longest.
const WORTH: Record<string, number> = {
  screen_view: 0,
  search: 1,
  product_view: 1,
  add_to_cart: 1,
  network: 2,
  error: 3,
};

// The page now open, as reported ("/products/:id"), and the ones before it.
let currentPage = "";
let trail: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending: Promise<void> | null = null;
let again = false;
// Used when this browser will not keep anything in localStorage.
let memoryQueue: WebEvent[] = [];
const recentErrors = new Map<string, number>();
const pagesSeen = new Map<string, number>();
const recentNetwork = new Map<string, number>();
let networkReports: number[] = [];
// The spell without a connection now going on, if there is one.
let offline: { since: number; failed: number; screen: string } | null = null;

const inBrowser = () => typeof window !== "undefined";
const isOnline = () => !inBrowser() || navigator.onLine !== false;

// ─── The waiting reports ─────────────────────────────────────────────────────

function readQueue(): WebEvent[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return memoryQueue;
  }
}

function writeQueue(queue: WebEvent[]) {
  memoryQueue = queue;
  try {
    if (queue.length) localStorage.setItem(STORE_KEY, JSON.stringify(queue));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Private browsing or a full store: they wait in memory instead.
  }
}

/** The signed-in account, from its token, so a report is filed under the right person. */
function signedInUser(): number | null {
  const token = tokenStore.access;
  if (!token) return null;
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "=")));
    const id = Number(payload.user_id);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function schedule(delay: number) {
  if (timer) {
    if (delay >= SEND_DELAY_MS) return;
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = null;
    void flushEvents();
  }, delay);
}

function push(
  event: Record<string, unknown> & { type: string },
  delay = SEND_DELAY_MS,
  at = new Date().toISOString()
) {
  if (!inBrowser()) return;
  try {
    const queue = readQueue();
    queue.push({ ...event, at, uid: signedInUser() });
    while (queue.length > MAX_WAITING) {
      // The oldest of the least telling kind.
      let drop = 0;
      for (let i = 1; i < queue.length; i++) {
        if ((WORTH[queue[i].type] ?? 0) < (WORTH[queue[drop].type] ?? 0)) drop = i;
      }
      queue.splice(drop, 1);
    }
    writeQueue(queue);
    schedule(delay);
  } catch {
    // Reporting must never break the page.
  }
}

type Outcome = "sent" | "drop" | "keep";

async function send(batch: WebEvent[], signedIn: boolean, keepalive: boolean): Promise<Outcome> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    // A token that cannot be refreshed just means the report goes in as "not
    // signed in".
    const token = signedIn ? await freshAccessToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    const body = JSON.stringify({
      events: batch.map(({ uid, ...event }) => event),
      app: { platform: "web" },
    });
    let res = await fetch(EVENTS_URL, { method: "POST", headers, body, keepalive });
    if (res.status === 401 && headers.Authorization) {
      // The sign-in has lapsed: file the report as "not signed in" instead.
      delete headers.Authorization;
      res = await fetch(EVENTS_URL, { method: "POST", headers, body, keepalive });
    }
    if (res.ok) return "sent";
    // Busy or down: try again later. Anything else it will never accept.
    return res.status === 408 || res.status === 429 || res.status >= 500 ? "keep" : "drop";
  } catch {
    return "keep";
  }
}

async function sendWaiting(keepalive: boolean) {
  if (!isOnline()) return;
  const me = signedInUser();
  // Another account's reports left in this browser are not sent under this one.
  if (me !== null) {
    const queue = readQueue();
    const mine = queue.filter((e) => e.uid === null || e.uid === me);
    if (mine.length !== queue.length) writeQueue(mine);
  }
  for (const uid of me === null ? [null] : [me, null]) {
    for (let round = 0; round < 10; round++) {
      const queue = readQueue();
      const batch = queue.filter((e) => e.uid === uid).slice(0, BATCH_SIZE);
      if (batch.length === 0) break;
      // Taken out while it is sent, so another tab does not send it as well.
      writeQueue(queue.filter((e) => !batch.includes(e)));
      if ((await send(batch, uid !== null, keepalive)) === "keep") {
        writeQueue([...batch, ...readQueue()]);
        return;
      }
    }
  }
}

/**
 * Send what is waiting now. One send runs at a time; a call made during it
 * gets one more pass afterwards, for anything added meanwhile.
 */
export function flushEvents(keepalive = false): Promise<void> {
  if (!inBrowser()) return Promise.resolve();
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (sending) {
    again = true;
    return sending;
  }
  sending = (async () => {
    do {
      again = false;
      await sendWaiting(keepalive);
    } while (again);
  })()
    .catch(() => undefined)
    .finally(() => {
      sending = null;
    });
  return sending;
}

// ─── What gets reported ──────────────────────────────────────────────────────

export function trackSearch(query: string, results: number) {
  const text = query.trim();
  if (text.length < 2) return;
  push({ type: "search", query: text.slice(0, 100), results });
}

export function trackProductView(productId: number) {
  push({ type: "product_view", product_id: productId });
}

export function trackAddToCart(productId: number, quantity: number) {
  push({ type: "add_to_cart", product_id: productId, quantity });
}

/** "/products/:id" for "/products/12/": one name for every product page. */
function pageName(path: string): string {
  const clean = (path || "").split(/[?#]/)[0].replace(/\/\d+(?=\/|$)/g, "/:id");
  return (clean.length > 1 ? clean.replace(/\/+$/, "") : clean).slice(0, 60);
}

/**
 * Kept up to date by the page shell. Each page opened is reported, so the
 * office can see how far people get (to the cart and no further, say), and an
 * error report can say how the person got there.
 */
export function noteWebScreen(path: string) {
  const page = pageName(path);
  if (!page || page === currentPage) return;
  const from = currentPage;
  currentPage = page;
  trail.push(page);
  if (trail.length > TRAIL_LENGTH + 1) trail = trail.slice(-(TRAIL_LENGTH + 1));

  const now = Date.now();
  const last = pagesSeen.get(page);
  if (last && now - last < PAGE_REPEAT_MS) return;
  pagesSeen.set(page, now);
  push({ type: "screen_view", screen: page, from: from || undefined });
}

type WebErrorKind = "render" | "js" | "toast" | "screen_error" | "web_page";

/**
 * A crash or error someone ran into on the website.
 *   render       — a page failed to draw
 *   js           — an error nothing caught
 *   toast        — an error pop-up they were shown
 *   screen_error — a page that could not load its content
 *   web_page     — the server sent a web page instead of an answer
 */
export function reportWebError(error: unknown, kind: WebErrorKind = "js", context?: RecentFailure) {
  if (!inBrowser()) return;
  try {
    const err = error as { message?: unknown; stack?: unknown } | null;
    const message = String(
      (err && typeof err === "object" && err.message) || error || "Unknown error"
    ).slice(0, 500);
    const screen = currentPage || pageName(window.location.pathname);
    const key = `${kind}|${screen}|${message}`;
    const now = Date.now();
    const last = recentErrors.get(key);
    if (last && now - last < REPEAT_ERROR_WINDOW_MS) return;
    recentErrors.set(key, now);
    if (recentErrors.size > 50) recentErrors.delete(recentErrors.keys().next().value as string);
    push(
      {
        type: "error",
        kind,
        message,
        screen,
        trail: trail[trail.length - 1] === screen ? trail.slice(0, -1) : trail.slice(-TRAIL_LENGTH),
        request: context?.request,
        status: context?.status,
        stack: typeof err?.stack === "string" ? err.stack.slice(0, 3000) : undefined,
      },
      URGENT_DELAY_MS
    );
  } catch {
    // ignore
  }
}

/**
 * A failure put in front of the person: an error pop-up, or a page that could
 * not load. With the request that failed just before it, when one did.
 *
 * Not while the browser is offline: everything fails then, and the spell
 * without a connection is reported once, when it ends.
 */
export function reportShownError(message: string, kind: "toast" | "screen_error") {
  if (!inBrowser() || !isOnline() || !message.trim()) return;
  const failure = recentFailure(RECENT_FAILURE_MS);
  // A pop-up about a refusal (a wrong password, a duplicate phone): the server
  // logged that itself, with its reason.
  if (kind === "toast" && failure?.status && failure.status >= 400 && failure.status < 500) return;
  reportWebError(message.trim(), kind, failure ?? undefined);
}

// ─── Requests that never reached the server ──────────────────────────────────

function onRequestProblem(problem: RequestProblem) {
  // No connection: counted, and reported once for the whole spell when it ends.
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

  if (problem.kind === "web_page") {
    reportWebError(problem.message || "Web page instead of an answer", "web_page", {
      request: problem.request,
      status: problem.status,
    });
    return;
  }
  push(
    {
      type: "network",
      kind: problem.kind,
      request: problem.request,
      message: problem.message,
      screen: currentPage || undefined,
    },
    URGENT_DELAY_MS
  );
}

function offlineStarted() {
  if (!offline) offline = { since: Date.now(), failed: 0, screen: currentPage };
}

/** The spell without a connection is over: one report for it, if it was long enough to matter. */
function offlineEnded() {
  if (!offline) return;
  const { since, failed, screen } = offline;
  offline = null;
  const seconds = Math.round((Date.now() - since) / 1000);
  if (seconds < OFFLINE_WORTH_REPORTING_S) return;
  // Dated when it began, so the log shows it where it happened.
  push(
    { type: "network", kind: "offline", seconds, failed: failed || undefined, screen: screen || undefined },
    URGENT_DELAY_MS,
    new Date(since).toISOString()
  );
}

let installed = false;

/**
 * Report errors nothing else caught and requests that got no answer, keep
 * track of time offline, and send what is waiting: as the tab closes, when the
 * connection or the server comes back, and now for anything left from before.
 */
export function installWebErrorReporting() {
  if (installed || !inBrowser()) return;
  installed = true;
  window.addEventListener("error", (e) => reportWebError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportWebError(e.reason));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushEvents(true);
  });
  subscribeRequestProblems(onRequestProblem);
  subscribeServerBack(() => void flushEvents());
  window.addEventListener("offline", offlineStarted);
  window.addEventListener("online", () => {
    offlineEnded();
    void flushEvents();
  });
  if (!isOnline()) offlineStarted();
  if (readQueue().length) schedule(SEND_DELAY_MS);
}
