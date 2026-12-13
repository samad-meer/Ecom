/**
 * The outbox: writes are saved first, sent oldest first, kept when there is no
 * answer, and dropped or flagged when the server refuses them.
 */

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Online/offline is driven by the test.
let mockOnline = true;
jest.mock('../network', () => ({
  isOnline: () => mockOnline,
  subscribeOnline: () => () => {},
  isNetworkError: (e: any) => /network request failed|timeout/i.test(String(e?.message)),
}));

jest.mock('../../services/activityEvents', () => ({ reportAppError: jest.fn() }));

let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `write-${++mockUuid}` }));

// What the "server" answers, one entry per request, in order.
type Answer = { status: number; body?: unknown } | Error;
const mockAnswers: Answer[] = [];
const mockSent: { url: string; init: any }[] = [];
jest.mock('../../services/authService', () => ({
  authedFetch: jest.fn(async (url: string, init: any) => {
    mockSent.push({ url, init });
    const next = mockAnswers.shift() ?? { status: 200, body: {} };
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
      text: async () => JSON.stringify(next.body ?? ''),
    };
  }),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  countUnsent, discardWrite, flushOutbox, getOutboxItems, onWriteSynced, retryWrite,
  setOutboxUser, submitWrite,
} from '../outbox';

const spec = (n: number) => ({
  kind: 'rider-delivery' as const,
  method: 'PATCH' as const,
  url: `https://api.test/orders/delivery/orders/${n}/`,
  body: { cash_amount: n },
  label: `Order #${n} delivered`,
  refId: n,
});

const clear = async () => {
  for (const it of getOutboxItems()) await discardWrite(it.id);
};

beforeEach(async () => {
  mockOnline = true;
  mockAnswers.length = 0;
  mockSent.length = 0;
  setOutboxUser(7);
  await flushOutbox();
  await clear();
  mockSent.length = 0;
});

test('online: the server answer comes straight back and nothing is left waiting', async () => {
  mockAnswers.push({ status: 200, body: { id: 1, status: 'Delivered' } });
  const result = await submitWrite(spec(1));
  expect(result).toEqual({ queued: false, data: { id: 1, status: 'Delivered' } });
  expect(await countUnsent()).toBe(0);
  expect(mockSent[0].init.headers['Idempotency-Key']).toMatch(/^write-\d+$/);
});

test('offline: saved on the phone, not sent, and stored', async () => {
  mockOnline = false;
  const result = await submitWrite(spec(2));
  expect(result.queued).toBe(true);
  expect(mockSent).toHaveLength(0);
  expect(await countUnsent()).toBe(1);
  const stored = JSON.parse((await AsyncStorage.getItem('offline_outbox_v1')) || '[]');
  expect(stored.map((it: any) => it.refId)).toContain(2);
});

test('coming back online sends what was saved, oldest first, with the same key every time', async () => {
  mockOnline = false;
  await submitWrite(spec(3));
  await submitWrite(spec(4));
  const keys = getOutboxItems().map((it) => it.id);

  mockOnline = true;
  mockAnswers.push(new Error('Network request failed'));   // first try: no answer
  await flushOutbox();
  expect(await countUnsent()).toBe(2);                       // nothing lost

  mockAnswers.push({ status: 200, body: { id: 3 } }, { status: 200, body: { id: 4 } });
  const synced: number[] = [];
  const stop = onWriteSynced((item) => synced.push(item.refId!));
  await flushOutbox();
  stop();

  expect(synced).toEqual([3, 4]);
  expect(await countUnsent()).toBe(0);
  const sentKeys = mockSent.map((s) => s.init.headers['Idempotency-Key']);
  expect(sentKeys).toEqual([keys[0], keys[0], keys[1]]);    // retry reused the key
});

test('a server error (5xx) keeps the write waiting and stops the run', async () => {
  mockOnline = false;
  await submitWrite(spec(5));
  await submitWrite(spec(6));
  mockOnline = true;
  mockAnswers.push({ status: 502 });
  await flushOutbox();
  expect(mockSent).toHaveLength(1);                          // #6 did not overtake #5
  expect(getOutboxItems().map((it) => it.status)).toEqual(['pending', 'pending']);
});

test('a refusal in the background is kept as failed with the reason, and can be retried', async () => {
  mockOnline = false;
  await submitWrite(spec(7));
  mockOnline = true;
  mockAnswers.push({ status: 400, body: { error: 'This delivery is complete and can no longer be changed.' } });
  await flushOutbox();
  const [item] = getOutboxItems();
  expect(item.status).toBe('failed');
  expect(item.error).toBe('This delivery is complete and can no longer be changed.');

  mockAnswers.push({ status: 200, body: { id: 7 } });
  await retryWrite(item.id);
  await flushOutbox();
  expect(await countUnsent()).toBe(0);
});

test('a refusal while the screen is waiting is thrown there and not kept', async () => {
  mockAnswers.push({ status: 400, body: { detail: 'Not allowed' } });
  await expect(submitWrite(spec(8))).rejects.toThrow('Not allowed');
  expect(await countUnsent()).toBe(0);
});

test("another user's waiting writes are not sent", async () => {
  mockOnline = false;
  await submitWrite(spec(9));
  setOutboxUser(8);
  mockOnline = true;
  await flushOutbox();
  expect(mockSent).toHaveLength(0);
  setOutboxUser(7);
  await flushOutbox();
  expect(mockSent).toHaveLength(1);
});
