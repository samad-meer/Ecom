import { API_URL } from '../constants/config';
import { reportError } from './crashReporting';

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

/** `res` itself when it is a normal API answer; a JSON error in its place when it is a web page. */
export const asApiAnswer = async (res: Response, url = ''): Promise<Response> => {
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

  return new Response(JSON.stringify({ detail }), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Web-Page-Status': String(res.status) },
  });
};

const urlOf = (input: unknown): string => {
  if (typeof input === 'string') return input;
  return String((input as { url?: string } | null)?.url ?? input ?? '');
};

/** `inner`, with every answer from `apiUrl` passed through asApiAnswer. */
export const guardFetch = (inner: Fetch, apiUrl: string): Fetch =>
  (async (input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) => {
    const res = await inner(input, init);
    const url = urlOf(input);
    return url.startsWith(apiUrl) ? asApiAnswer(res, url) : res;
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
