"use client";

import { API_URL } from "./constants";
import { freshAccessToken, tokenStore } from "./api/client";

/**
 * What the website tells the office about how it is used, for the admin's
 * activity log: shop searches, product views, add-to-cart, and errors.
 *
 * Gathered for a few seconds and sent together to /activities/events/. Best
 * effort only: a report that cannot be sent is dropped, and nothing here ever
 * signs anyone out or interrupts the page.
 */

type WebEvent = Record<string, unknown> & { type: string; at: string };

const SEND_DELAY_MS = 5000;
const MAX_WAITING = 100;
const REPEAT_ERROR_WINDOW_MS = 60000;
// How many pages an error report lists before the one it happened on.
const TRAIL_LENGTH = 8;

let waiting: WebEvent[] = [];
// The pages opened most recently, oldest first, ending with the current one.
let trail: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const recentErrors = new Map<string, number>();

async function send(events: WebEvent[], keepalive = false) {
  if (events.length === 0) return;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    // Signed in: filed under the account. A token that cannot be refreshed
    // just means the report goes in as "not signed in".
    const token = tokenStore.access ? await freshAccessToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    const body = JSON.stringify({ events, app: { platform: "web" } });
    const url = `${API_URL}/activities/events/`;
    const res = await fetch(url, { method: "POST", headers, body, keepalive });
    if (res.status === 401 && headers.Authorization) {
      // The sign-in has lapsed: file the report as "not signed in" instead.
      delete headers.Authorization;
      await fetch(url, { method: "POST", headers, body, keepalive });
    }
  } catch {
    // Best effort.
  }
}

/** Send what is waiting now. */
export function flushEvents(keepalive = false) {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const batch = waiting;
  waiting = [];
  return send(batch, keepalive);
}

function push(event: Record<string, unknown> & { type: string }, delay = SEND_DELAY_MS) {
  if (typeof window === "undefined") return;
  waiting.push({ ...event, at: new Date().toISOString() });
  if (waiting.length > MAX_WAITING) waiting = waiting.slice(-MAX_WAITING);
  if (timer && delay >= SEND_DELAY_MS) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    flushEvents();
  }, delay);
}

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

/** Kept up to date by the page shell, so an error report says how the person got there. */
export function noteWebScreen(path: string) {
  const page = path.slice(0, 60);
  if (!page || trail[trail.length - 1] === page) return;
  trail.push(page);
  if (trail.length > TRAIL_LENGTH + 1) trail = trail.slice(-(TRAIL_LENGTH + 1));
}

/** A crash or error someone ran into on the website. */
export function reportWebError(error: unknown, kind: "render" | "js" = "js") {
  if (typeof window === "undefined") return;
  try {
    const err = error as { message?: unknown; stack?: unknown } | null;
    const message = String(
      (err && typeof err === "object" && err.message) || error || "Unknown error"
    ).slice(0, 500);
    const screen = window.location.pathname.slice(0, 60);
    const key = `${kind}|${screen}|${message}`;
    const now = Date.now();
    const last = recentErrors.get(key);
    if (last && now - last < REPEAT_ERROR_WINDOW_MS) return;
    recentErrors.set(key, now);
    push(
      {
        type: "error",
        kind,
        message,
        screen,
        trail: trail[trail.length - 1] === screen ? trail.slice(0, -1) : trail.slice(-TRAIL_LENGTH),
        stack: typeof err?.stack === "string" ? err.stack.slice(0, 3000) : undefined,
      },
      1000
    );
  } catch {
    // ignore
  }
}

let installed = false;

/** Report errors nothing else caught, and send what is waiting as the tab closes. */
export function installWebErrorReporting() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => reportWebError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportWebError(e.reason));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushEvents(true);
  });
}
