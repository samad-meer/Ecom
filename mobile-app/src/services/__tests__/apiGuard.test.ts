/**
 * A web page sent in place of an API answer must reach the app as a JSON
 * error under a failing status, never as a parse failure or a success.
 */

jest.mock('../../constants/config', () => ({ API_URL: 'https://api.test/api' }));

const mockReported: { error: Error; context: any }[] = [];
jest.mock('../crashReporting', () => ({
  reportError: (error: Error, context: any) => { mockReported.push({ error, context }); },
}));

import { asApiAnswer, guardFetch } from '../apiGuard';

const page = (status: number, title: string) =>
  new Response(`<!DOCTYPE html>\n<html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=UTF-8' },
  });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  mockReported.length = 0;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

test('a normal JSON answer is passed through untouched', async () => {
  const res = json(200, [{ id: 1 }]);
  expect(await asApiAnswer(res)).toBe(res);
});

test('the host error page becomes a JSON error with the same status', async () => {
  const out = await asApiAnswer(page(503, '503 Service Unavailable'));
  expect(out.status).toBe(503);
  expect(out.ok).toBe(false);
  // This is the call that used to throw "JSON Parse error: Unexpected character: <".
  const body = await out.json();
  expect(body.detail).toBe('The server is busy or restarting. Please try again in a moment. (HTTP 503: Service Unavailable)');
});

test('a page sent under 200 is not a success', async () => {
  const out = await asApiAnswer(page(200, 'One moment, please...'));
  // 503, so reads retry or use the saved copy and the outbox keeps the write.
  expect(out.status).toBe(503);
  expect(out.ok).toBe(false);
  expect((await out.json()).detail).toContain('(HTTP 200: One moment, please...)');
});

test('a refusal keeps its own status', async () => {
  const out = await asApiAnswer(page(404, 'Not Found'));
  expect(out.status).toBe(404);
  expect((await out.json()).detail).toBe('The server could not handle this request. (HTTP 404: Not Found)');
});

test('a page with no title still gives a readable error', async () => {
  const res = new Response('<html><body>oops</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
  expect((await (await asApiAnswer(res)).json()).detail).toBe(
    'The server is busy or restarting. Please try again in a moment. (HTTP 502)',
  );
});

test('each kind of page is reported once, without the query string', async () => {
  const url = 'https://api.test/api/orders/admin/customers/?search=Ali%20Khan';
  await asApiAnswer(page(508, '508 Resource Limit Is Reached'), url);
  await asApiAnswer(page(508, '508 Resource Limit Is Reached'), url);
  expect(mockReported).toHaveLength(1);
  expect(mockReported[0].context).toMatchObject({ path: '/orders/admin/customers/', status: 508 });
  expect(JSON.stringify(mockReported[0])).not.toContain('Ali');
});

test('only API addresses are guarded', async () => {
  const inner = jest.fn(async (input: any) => page(200, String(input)));
  const guarded = guardFetch(inner as any, 'https://api.test/api');

  const elsewhere = await guarded('https://example.test/some-page');
  expect(elsewhere.status).toBe(200);
  expect(await elsewhere.text()).toContain('<!DOCTYPE html>');

  const api = await guarded('https://api.test/api/products/');
  expect(api.status).toBe(503);
  expect((await api.json()).detail).toContain('Please try again in a moment');
});

test('a failed request still fails the same way', async () => {
  const guarded = guardFetch((async () => { throw new TypeError('Network request failed'); }) as any, 'https://api.test/api');
  await expect(guarded('https://api.test/api/products/')).rejects.toThrow('Network request failed');
});

describe('requests that go wrong are noted for the activity log', () => {
  const API = 'https://api.test/api';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const problems = require('../requestProblems') as typeof import('../requestProblems');
  let noted: any[] = [];
  let unsubscribe: () => void;

  beforeEach(() => {
    noted = [];
    unsubscribe = problems.subscribeRequestProblems((p) => noted.push(p));
  });
  afterEach(() => unsubscribe());

  test('no answer at all: the request, without ids or the query string', async () => {
    const guarded = guardFetch((async () => { throw new TypeError('Network request failed'); }) as any, API);
    await expect(guarded(`${API}/orders/42/confirm/?phone=0300`, { method: 'post' })).rejects.toThrow();
    expect(noted).toEqual([
      { kind: 'unreachable', request: 'POST /orders/:id/confirm/', message: 'Network request failed' },
    ]);
  });

  test('given up on after a long wait: too slow; cancelled at once: nothing', async () => {
    const aborted = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValueOnce(1000).mockReturnValueOnce(26000);
    const slow = guardFetch((async () => { throw aborted(); }) as any, API);
    await expect(slow(`${API}/products/`)).rejects.toThrow('Aborted');
    expect(noted).toEqual([{ kind: 'timeout', request: 'GET /products/', seconds: 25 }]);

    now.mockReturnValueOnce(1000).mockReturnValueOnce(1500);
    await expect(slow(`${API}/products/`)).rejects.toThrow('Aborted');
    expect(noted).toHaveLength(1);
  });

  test('a web page: noted with its status, and remembered for the message box that follows', async () => {
    const guarded = guardFetch((async () => page(503, '503 Service Unavailable')) as any, API);
    await guarded(`${API}/auth/login/`, { method: 'POST' });
    expect(noted).toEqual([{
      kind: 'web_page', request: 'POST /auth/login/', status: 503, message: 'HTTP 503 Service Unavailable',
    }]);
    expect(problems.recentFailure()).toEqual({ request: 'POST /auth/login/', status: 503 });
  });

  test('a refusal is remembered but is no problem; a good answer says the server is back', async () => {
    const back = jest.fn();
    const stop = problems.subscribeServerBack(back);
    const answers = [json(400, { detail: 'Bad' }), json(200, {})];
    const guarded = guardFetch((async () => answers.shift()) as any, API);

    problems.noteRequestProblem({ kind: 'unreachable', request: 'GET /x/' });
    noted = [];
    await guarded(`${API}/addresses/7/`, { method: 'DELETE' });
    expect(noted).toEqual([]);
    expect(problems.recentFailure()).toEqual({ request: 'DELETE /addresses/:id/', status: 400 });
    expect(back).toHaveBeenCalledTimes(1); // a 400 is still an answer
    await guarded(`${API}/products/`);
    expect(back).toHaveBeenCalledTimes(1); // once per bad spell
    stop();
  });

  test("the activity log's own reports are not watched, or a down server would loop", async () => {
    const guarded = guardFetch((async () => { throw new TypeError('Network request failed'); }) as any, API);
    await expect(guarded(`${API}/activities/events/`, { method: 'POST' })).rejects.toThrow();
    expect(noted).toEqual([]);
  });
});
