/**
 * The app's reports for the admin's activity log: kept on the phone until the
 * server has them, filed under the right person, and never a flood.
 */

// An in-memory stand-in for the queue file.
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: class {
    name: string;
    constructor(_dir: string, name: string) { this.name = name; }
    get exists() { return mockFiles.has(this.name); }
    textSync() { return mockFiles.get(this.name) ?? ''; }
    write(text: string) { mockFiles.set(this.name, text); }
  },
}));
jest.mock('expo-constants', () => ({ expoConfig: { version: '9.9.9' } }));
jest.mock('../clientInfo', () => ({
  APP_INFO: { version: '9.9.9', platform: 'android', os: '14', device: 'samsung SM-A245F' },
}));

let mockOnline = true;
// The module subscribes while it loads, before this file's own variables exist.
jest.mock('../../offline/network', () => {
  const listeners: ((online: boolean) => void)[] = [];
  return {
    isOnline: () => mockOnline !== false,
    subscribeOnline: (fn: (online: boolean) => void) => {
      listeners.push(fn);
      return () => {};
    },
    listeners,
  };
});
/** The phone's connection changes, as NetInfo would tell it. */
const goOnline = (online: boolean) => {
  mockOnline = online;
  (require('../../offline/network').listeners as ((o: boolean) => void)[]).forEach((fn) => fn(online));
};

type Sent = { url: string; body: any; signedIn: boolean };
const mockSent: Sent[] = [];
const mockAnswers: number[] = [];
const answer = (signedIn: boolean) => async (url: string, init: any) => {
  mockSent.push({ url, body: JSON.parse(init.body), signedIn });
  const status = mockAnswers.shift() ?? 200;
  return { ok: status >= 200 && status < 300, status };
};
jest.mock('../authService', () => ({
  authedFetch: jest.fn((url: string, init: any) => answer(true)(url, init)),
  fetchWithDeadline: jest.fn((url: string, init: any) => answer(false)(url, init)),
}));

import { Alert } from 'react-native';
import {
  flushEvents, installAlertReporting, reportAppError, reportShownError, setCurrentScreen,
  setEventsUser, trackAddToCart, trackProductView, trackSearch,
} from '../activityEvents';
import { noteRequestAnswer, noteRequestProblem } from '../requestProblems';

const waiting = () => JSON.parse(mockFiles.get('activity-events.json') || '[]');
const waitingOf = (type: string) => waiting().filter((e: any) => e.type === type);

beforeEach(async () => {
  mockOnline = true;
  mockAnswers.length = 0;
  setEventsUser(null);
  await flushEvents();
  mockFiles.clear();
  mockSent.length = 0;
});

test('events wait on the phone and go together, signed in as who made them', async () => {
  setEventsUser(5);
  trackSearch('  refill ', 2);
  trackProductView(11);
  trackAddToCart(11, 3);
  trackSearch('a', 0); // too short to mean anything
  expect(waiting()).toHaveLength(3);

  await flushEvents();
  expect(mockSent).toHaveLength(1);
  const [{ body, signedIn, url }] = mockSent;
  expect(url).toMatch(/\/activities\/events\/$/);
  expect(signedIn).toBe(true);
  expect(body.app).toEqual({ version: '9.9.9', platform: 'android', os: '14', device: 'samsung SM-A245F' });
  expect(body.events.map((e: any) => e.type)).toEqual(['search', 'product_view', 'add_to_cart']);
  expect(body.events[0]).toMatchObject({ query: 'refill', results: 2 });
  expect(body.events[0].uid).toBeUndefined(); // the server decides who it was
  expect(waiting()).toEqual([]);
});

test('offline or a server fault: kept for later; a refusal: dropped', async () => {
  setEventsUser(5);
  trackSearch('tap', 0);
  mockOnline = false;
  await flushEvents();
  expect(mockSent).toHaveLength(0);
  expect(waiting()).toHaveLength(1);

  mockOnline = true;
  mockAnswers.push(503);
  await flushEvents();
  expect(waiting()).toHaveLength(1);

  mockAnswers.push(400);
  await flushEvents();
  expect(waiting()).toEqual([]);
});

test('a crash on the login screen goes without signing in', async () => {
  setCurrentScreen('Login');
  reportAppError(new Error('boom'), { kind: 'render' });
  await flushEvents();
  expect(mockSent[0].signedIn).toBe(false);
  expect(mockSent[0].body.events.find((e: any) => e.type === 'error')).toMatchObject({
    type: 'error', kind: 'render', message: 'boom', screen: 'Login', fatal: false,
  });
});

test('the same error on every render is reported once', () => {
  setCurrentScreen('Orders');
  for (let i = 0; i < 20; i++) reportAppError(new Error('loop'), { kind: 'render' });
  reportAppError(new Error('different'), { kind: 'render' });
  expect(waitingOf('error').map((e: any) => e.message)).toEqual(['loop', 'different']);
});

test("another account's leftovers are not sent under this one", async () => {
  setEventsUser(5);
  trackSearch('from five', 1);
  setEventsUser(null);
  setEventsUser(6);
  trackSearch('from six', 1);
  await flushEvents();
  const queries = mockSent.flatMap((s) => s.body.events.map((e: any) => e.query));
  expect(queries).toEqual(['from six']);
});

test('a crash report lists the screens that led to it', () => {
  for (const name of ['Home', 'ProductDetail', 'ProductDetail', 'Cart', 'Checkout']) setCurrentScreen(name);
  reportAppError(new Error('trail'), { kind: 'js', fatal: true });
  reportAppError('refused', { kind: 'sync' });
  const [crash, refused] = waitingOf('error');
  expect(crash).toMatchObject({ screen: 'Checkout', fatal: true });
  // Earlier tests' screens come first; a repeated screen is listed once.
  expect(crash.trail.slice(-3)).toEqual(['Home', 'ProductDetail', 'Cart']);
  expect(refused.trail).toBeUndefined();
});

test('the trail keeps only the last few screens', () => {
  for (let i = 0; i < 20; i++) setCurrentScreen(`Screen${i}`);
  reportAppError(new Error('long trail'), { kind: 'render' });
  const [crash] = waitingOf('error');
  expect(crash.trail).toEqual(['Screen11', 'Screen12', 'Screen13', 'Screen14', 'Screen15', 'Screen16', 'Screen17', 'Screen18']);
  expect(crash.screen).toBe('Screen19');
});

test('each screen opened is reported once in a while, with where they came from', () => {
  setCurrentScreen('Shop1');
  setCurrentScreen('Cart1');
  setCurrentScreen('Shop1'); // back again straight away: the same visit
  setCurrentScreen('Checkout1');
  const visits = waitingOf('screen_view').map((e: any) => [e.screen, e.from]);
  expect(visits.slice(-2)).toEqual([['Cart1', 'Shop1'], ['Checkout1', 'Shop1']]);
  expect(visits.filter(([screen]: string[]) => screen === 'Shop1')).toHaveLength(1);
});

test('a request that got no answer is reported once, from the screen it failed on', async () => {
  setCurrentScreen('Orders');
  const problem = { kind: 'unreachable' as const, request: 'GET /orders/', message: 'Network request failed' };
  noteRequestProblem(problem);
  noteRequestProblem(problem); // again at once: not a second report
  noteRequestProblem({ kind: 'timeout', request: 'POST /orders/', seconds: 30 });
  expect(waitingOf('network')).toEqual([
    expect.objectContaining({ kind: 'unreachable', request: 'GET /orders/', message: 'Network request failed', screen: 'Orders' }),
    expect.objectContaining({ kind: 'timeout', request: 'POST /orders/', seconds: 30 }),
  ]);

  // Reports wait while the server is unreachable, and go once it answers again.
  mockAnswers.push(503);
  await flushEvents();
  expect(waitingOf('network')).toHaveLength(2);
  noteRequestAnswer('GET /products/', 200);
  await flushEvents();
  expect(waiting()).toEqual([]);
});

test('a web page instead of an answer is reported as an error with its request', () => {
  noteRequestProblem({ kind: 'web_page', request: 'POST /auth/login/', status: 503, message: 'HTTP 503 Service Unavailable' });
  expect(waitingOf('error')).toEqual([
    expect.objectContaining({ kind: 'web_page', message: 'HTTP 503 Service Unavailable', request: 'POST /auth/login/', status: 503 }),
  ]);
});

test('a spell without signal is one report, dated when it began', () => {
  const start = Date.parse('2026-12-17T10:00:00Z');
  const now = jest.spyOn(Date, 'now').mockReturnValue(start);
  try {
    setCurrentScreen('Receipts');
    goOnline(false);
    noteRequestProblem({ kind: 'unreachable', request: 'GET /receipts/', message: 'Network request failed' });
    noteRequestProblem({ kind: 'unreachable', request: 'GET /orders/', message: 'Network request failed' });
    reportShownError('Error', 'Could not load receipts', 'alert'); // everything fails offline
    expect(waiting().filter((e: any) => e.type !== 'screen_view')).toEqual([]);

    now.mockReturnValue(start + 12 * 60000);
    goOnline(true);
    expect(waitingOf('network')).toEqual([
      expect.objectContaining({
        kind: 'offline', seconds: 720, failed: 2, screen: 'Receipts', at: '2026-12-17T10:00:00.000Z',
      }),
    ]);

    // A moment without signal is not news.
    goOnline(false);
    now.mockReturnValue(start + 12 * 60000 + 20000);
    goOnline(true);
    expect(waitingOf('network')).toHaveLength(1);
  } finally {
    now.mockRestore();
    mockOnline = true;
  }
});

test('failure message boxes are reported with the request that failed; notices and questions are not', () => {
  const shown = jest.fn();
  Alert.alert = shown as any;
  installAlertReporting();
  installAlertReporting(); // twice: still one report per box

  setCurrentScreen('Login');
  noteRequestAnswer('POST /auth/login/', 503);
  Alert.alert('Login Failed', 'The server is busy or restarting. (HTTP 503)');
  Alert.alert('لاگ ان ناکام', 'Invalid credentials');
  Alert.alert('Saved', 'Your address was saved.');
  Alert.alert('Discard this change?', 'This cannot be undone.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Discard' }]);
  // A refusal the server logged itself, with its reason.
  noteRequestAnswer('POST /addresses/', 400);
  Alert.alert('Not saved', 'Enter a phone number.');

  expect(shown).toHaveBeenCalledTimes(5); // every box is still shown
  expect(waitingOf('error')).toEqual([
    expect.objectContaining({
      kind: 'alert', message: 'Login Failed: The server is busy or restarting. (HTTP 503)',
      screen: 'Login', request: 'POST /auth/login/', status: 503,
    }),
    expect.objectContaining({ kind: 'alert', message: 'لاگ ان ناکام: Invalid credentials' }),
  ]);
});

test('an error shown in place of a screen is reported, whatever its words', () => {
  setCurrentScreen('Products1');
  reportShownError('Could not load this', 'JSON Parse error: Unexpected character: <', 'screen_error');
  reportShownError('Products', 'Something odd', 'screen_error');
  expect(waitingOf('error').map((e: any) => [e.kind, e.message, e.screen])).toEqual([
    ['screen_error', 'Could not load this: JSON Parse error: Unexpected character: <', 'Products1'],
    ['screen_error', 'Products: Something odd', 'Products1'],
  ]);
});

test('over the cap, screen visits and shopping go before errors', () => {
  reportAppError(new Error('keep me'), { kind: 'js' });
  for (let i = 0; i < 320; i++) trackSearch(`water ${i}`, 1);
  const kept = waiting();
  expect(kept).toHaveLength(300);
  expect(kept[0]).toMatchObject({ type: 'error', message: 'keep me' });
  expect(kept[1].query).toBe('water 21');
});
