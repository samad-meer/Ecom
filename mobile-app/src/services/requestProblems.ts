/**
 * Requests that went wrong before the server could say anything about them:
 * no signal, a server that could not be reached, one that took too long, or a
 * web page sent where an answer belonged. The server never sees these, so its
 * own log cannot show them; only the phone can tell.
 *
 * The fetch guard (apiGuard.ts) sees every request the app makes and notes
 * problems here. The activity log (activityEvents.ts) listens and reports
 * them. They meet here rather than importing each other so the guard stays
 * small and needs neither the log's file nor its sending.
 *
 * Also remembers the last failed request for a little while, so a message box
 * that follows a failure can say which request it was about.
 */

export type RequestProblemKind = 'unreachable' | 'timeout' | 'web_page';

export interface RequestProblem {
  kind: RequestProblemKind;
  /** "POST /auth/login/": method and path, with ids as :id and no query string. */
  request: string;
  /** The status the answer came under (a web page only). */
  status?: number;
  /** The error text: "Network request failed", "HTTP 503 Service Unavailable". */
  message?: string;
  /** How long it waited before giving up (a timeout only). */
  seconds?: number;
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
 * "POST /auth/login/" for a request to `${apiUrl}/auth/login/?x=1`. Ids become
 * :id so the same kind of request adds up under one name, and the query string
 * is left off: it can carry a customer's name or phone number.
 */
export const describeRequest = (method: string | undefined, url: string, apiUrl: string): string => {
  const path = (url.startsWith(apiUrl) ? url.slice(apiUrl.length) : url)
    .split(/[?#]/)[0]
    .replace(/\/\d+(?=\/|$)/g, '/:id');
  return `${(method || 'GET').toUpperCase()} ${path || '/'}`.slice(0, 120);
};

const tell = <T extends unknown[]>(listeners: Set<(...args: T) => void>, ...args: T) => {
  listeners.forEach((fn) => {
    try { fn(...args); } catch { /* one bad listener must not stop the others */ }
  });
};

/** A request got no usable answer. */
export const noteRequestProblem = (problem: RequestProblem) => {
  lastFailure = { request: problem.request, status: problem.status, at: Date.now() };
  troubled = true;
  tell(problemListeners, problem);
};

/** The server answered: remembered if it was a failure; news if it is back. */
export const noteRequestAnswer = (request: string, status: number) => {
  if (status >= 400) lastFailure = { request, status, at: Date.now() };
  if (status < 500 && troubled) {
    troubled = false;
    tell(backListeners);
  }
};

/** The request that failed in the last `withinMs`, if one did. */
export const recentFailure = (withinMs = 15000): RecentFailure | null => {
  if (!lastFailure || Date.now() - lastFailure.at > withinMs) return null;
  const { request, status } = lastFailure;
  return status ? { request, status } : { request };
};

export const subscribeRequestProblems = (fn: (problem: RequestProblem) => void) => {
  problemListeners.add(fn);
  return () => { problemListeners.delete(fn); };
};

/** Called once when the server answers again after a problem. */
export const subscribeServerBack = (fn: () => void) => {
  backListeners.add(fn);
  return () => { backListeners.delete(fn); };
};
