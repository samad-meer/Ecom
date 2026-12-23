import { API_URL } from '../constants/config';
import { reportError } from './crashReporting';
import { describeRequest, noteRequestAnswer, noteRequestProblem } from './requestProblems';

/**
 * The API answers in JSON, always. When something standing in front of it
 * answers instead, the reply is a web page: the host's own error page while
 * the app behind it is waking up or over its limits, a security check, a
 * "not found" for an address the server does not have yet.
 *
 * Nothing in the app expected that, and it went wrong in two ways:
 *
 *   - Every `response.json()` choked on the page's first character, so the
 *     sign-in form and the shop showed "JSON Parse error: Unexpected
 *     character: <".
 *   - Worse, a page sent under a 200 status looked like success. The outbox
 *     treats any OK answer as "the server has it" and drops the write, so a
 *     rider's delivery or a cash payment could be thrown away unrecorded.
 *
 * So a web page from an API address is swapped here, once, for the kind of
 * answer the app already handles everywhere: a JSON body with a `detail` line
 * under a failing status. A page under a success status becomes a 503, which
 * the read paths retry and answer from the saved copy, and which the outbox
 * keeps for later.
 *
 * Being the one place every request passes, it is also where the app notices
 * the failures the server never hears of: no answer at all, an answer that
 * took too long, a web page. Those are noted for the activity log (see
 * requestProblems.ts), so the office sees them without each screen having to
 * say so.
 */

type Fetch = typeof fetch;

/** The page's own name for itself: "503 Service Unavailable", "One moment, please...". */
const titleOf = (page: string): string => {
  const found = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page) || /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(page);
  return (found ? found[1] : '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
};

const reported = new Set<string>();

/** Once per kind of page per run: one bad minute must not send a hundred reports. */
const report = (url: string, status: number, title: string, page: string) => {
  const kind = `${status}|${title}`;
  if (reported.has(kind)) return;
  reported.add(kind);
  // The path only: a query string can carry a customer's name or phone number.
  const path = url.slice(API_URL.length).split('?')[0];
  console.warn(`API answered with a web page: HTTP ${status} ${title} (${path})`);
  reportError(new Error(`API answered with a web page: HTTP ${status} ${title}`.trim()), {
    path,
    status,
    title,
    page: page.slice(0, 500),
  });
};

/**
 * `res` itself when it is a normal API answer; a JSON error in its place when
 * it is a web page. Given `request` ("POST /auth/login/"), a page is also noted
 * for the activity log.
 */
export const asApiAnswer = async (res: Response, url = '', request = ''): Promise<Response> => {
  const type = (res.headers?.get?.('content-type') || '').toLowerCase();
  if (!type.includes('text/html')) return res;

  let page = '';
  try { page = await res.text(); } catch { /* the status alone still says enough */ }
  const title = titleOf(page);
  // A page is never a success, whatever status it was sent under.
  const status = res.status >= 400 && res.status <= 599 ? res.status : 503;
  report(url, res.status, title, page);

  const what = status >= 500
    ? 'The server is busy or restarting. Please try again in a moment.'
    : 'The server could not handle this request.';
  // The code stays in the message: a screenshot of it is often all we get,
  // and it is the difference between knowing what answered and guessing.
  const named = title.replace(new RegExp(`^${res.status}\\s*[-:]?\\s*`), '');
  const detail = `${what} (HTTP ${res.status}${named ? `: ${named}` : ''})`;
  if (request) {
    noteRequestProblem({
      kind: 'web_page', request, status: res.status,
      message: `HTTP ${res.status}${named ? ` ${named}` : ''}`,
    });
  }

  return new Response(JSON.stringify({ detail }), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Web-Page-Status': String(res.status) },
  });
};

const urlOf = (input: unknown): string => {
  if (typeof input === 'string') return input;
  return String((input as { url?: string } | null)?.url ?? input ?? '');
};

// The activity log's own reports: a failure to send one is not reported, or
// a server that is down would be asked to log that it is down, again and again.
const NOT_WATCHED = '/activities/events/';

// An abort this late is the app giving up on a slow server (its deadlines run
// from 12 to 30 seconds); an earlier one is a screen cancelling what it no longer
// needs.
const SLOW_MS = 10000;

const methodOf = (input: unknown, init?: RequestInit): string | undefined =>
  init?.method || (input as { method?: string } | null)?.method;

const noteFailure = (error: unknown, request: string, startedAt: number) => {
  const err = error as { name?: unknown; message?: unknown } | null;
  const message = String(err?.message ?? error ?? '').slice(0, 200);
  const waited = Date.now() - startedAt;
  if (err?.name === 'AbortError' || /abort/i.test(message)) {
    if (waited >= SLOW_MS) {
      noteRequestProblem({ kind: 'timeout', request, seconds: Math.round(waited / 1000) });
    }
    return;
  }
  noteRequestProblem({ kind: 'unreachable', request, message: message || 'No answer' });
};

/**
 * `inner`, with every answer from `apiUrl` passed through asApiAnswer, and
 * every request to it that fails noted for the activity log.
 */
export const guardFetch = (inner: Fetch, apiUrl: string): Fetch =>
  (async (input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) => {
    const url = urlOf(input);
    if (!url.startsWith(apiUrl)) return inner(input, init);

    const watched = !url.includes(NOT_WATCHED);
    const request = watched ? describeRequest(methodOf(input, init), url, apiUrl) : '';
    const startedAt = Date.now();
    let res: Response;
    try {
      res = await inner(input, init);
    } catch (error) {
      if (watched) {
        try { noteFailure(error, request, startedAt); } catch { /* never in the way */ }
      }
      throw error;
    }
    const answer = await asApiAnswer(res, url, request);
    // A page was noted as a problem already, and is no sign the server is back.
    if (watched && answer === res) {
      try { noteRequestAnswer(request, answer.status); } catch { /* never in the way */ }
    }
    return answer;
  }) as Fetch;

let installed = false;

/**
 * Put the guard on the global fetch. Done there, not in a helper, because some
 * thirty call sites use fetch directly; a helper would only cover the ones
 * that remembered to call it.
 */
export const installApiGuard = () => {
  if (installed || typeof globalThis.fetch !== 'function') return;
  installed = true;
  globalThis.fetch = guardFetch(globalThis.fetch.bind(globalThis), API_URL);
};
