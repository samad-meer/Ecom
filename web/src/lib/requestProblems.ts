/**
 * Requests that went wrong before the server could say anything about them:
 * the server could not be reached, or something in front of it sent a web page
 * where an answer belonged. The server never sees these, so its own log cannot
 * show them; only the browser can tell.
 *
 * apiFetch notes them here and the activity log (events.ts) reports them. They
 * meet here rather than importing each other, which would make a loop.
 *
 * Also remembers the last failed request for a little while, so an error
 * pop-up that follows a failure can say which request it was about.
 */

export type RequestProblemKind = "unreachable" | "web_page";

export interface RequestProblem {
  kind: RequestProblemKind;
  /** "POST /auth/login/": method and path, with ids as :id and no query string. */
  request: string;
  /** The status the answer came under (a web page only). */
  status?: number;
  /** The error text: "Failed to fetch", "HTTP 503 Service Unavailable". */
  message?: string;
}

export interface RecentFailure {
  request: string;
  status?: number;
}

const problemListeners = new Set<(problem: RequestProblem) => void>();
const backListeners = new Set<() => void>();
let lastFailure: (RecentFailure & { at: number }) | null = null;
// A problem was noted and the server has not answered properly since.
let troubled = false;

/**
 * "GET /orders/:id/" for a request to "/orders/42/?status=x". Ids become :id
 * so the same kind of request adds up under one name, and the query string is
 * left off: it can carry a customer's name or phone number.
 */
export function describeRequest(method: string | undefined, path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/\/\d+(?=\/|$)/g, "/:id");
  return `${(method || "GET").toUpperCase()} ${clean || "/"}`.slice(0, 120);
}

function tell<T extends unknown[]>(listeners: Set<(...args: T) => void>, ...args: T) {
  listeners.forEach((fn) => {
    try {
      fn(...args);
    } catch {
      // One bad listener must not stop the others.
    }
  });
}

/** A request got no usable answer. */
export function noteRequestProblem(problem: RequestProblem) {
  lastFailure = { request: problem.request, status: problem.status, at: Date.now() };
  troubled = true;
  tell(problemListeners, problem);
}

/** The server answered: remembered if it was a failure; news if it is back. */
export function noteRequestAnswer(request: string, status: number) {
  if (status >= 400) lastFailure = { request, status, at: Date.now() };
  if (status < 500 && troubled) {
    troubled = false;
    tell(backListeners);
  }
}

/** The request that failed in the last `withinMs`, if one did. */
export function recentFailure(withinMs = 15000): RecentFailure | null {
  if (!lastFailure || Date.now() - lastFailure.at > withinMs) return null;
  const { request, status } = lastFailure;
  return status ? { request, status } : { request };
}

export function subscribeRequestProblems(fn: (problem: RequestProblem) => void) {
  problemListeners.add(fn);
  return () => {
    problemListeners.delete(fn);
  };
}

/** Called once when the server answers again after a problem. */
export function subscribeServerBack(fn: () => void) {
  backListeners.add(fn);
  return () => {
    backListeners.delete(fn);
  };
}
