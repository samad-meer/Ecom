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
jest.mock('../../offline/network', () => ({
  isOnline: () => mockOnline,
  subscribeOnline: () => () => {},
}));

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

import {
  flushEvents, reportAppError, setCurrentScreen, setEventsUser, trackAddToCart, trackProductView,
  trackSearch,
} from '../activityEvents';

const waiting = () => JSON.parse(mockFiles.get('activity-events.json') || '[]');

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
  expect(mockSent[0].body.events[0]).toMatchObject({
    type: 'error', kind: 'render', message: 'boom', screen: 'Login', fatal: false,
  });
});

test('the same error on every render is reported once', () => {
  setCurrentScreen('Orders');
  for (let i = 0; i < 20; i++) reportAppError(new Error('loop'), { kind: 'render' });
  reportAppError(new Error('different'), { kind: 'render' });
  expect(waiting().map((e: any) => e.message)).toEqual(['loop', 'different']);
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
  const [crash, refused] = waiting();
  expect(crash).toMatchObject({ screen: 'Checkout', fatal: true });
  // Earlier tests' screens come first; a repeated screen is listed once.
  expect(crash.trail.slice(-3)).toEqual(['Home', 'ProductDetail', 'Cart']);
  expect(refused.trail).toBeUndefined();
});

test('the trail keeps only the last few screens', () => {
  for (let i = 0; i < 20; i++) setCurrentScreen(`Screen${i}`);
  reportAppError(new Error('long trail'), { kind: 'render' });
  const [crash] = waiting();
  expect(crash.trail).toEqual(['Screen11', 'Screen12', 'Screen13', 'Screen14', 'Screen15', 'Screen16', 'Screen17', 'Screen18']);
  expect(crash.screen).toBe('Screen19');
});
