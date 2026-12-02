jest.mock('../outbox', () => ({ useOutbox: () => [], onWriteSynced: () => () => {} }));

import { overlayUpdates, pendingCreations, upsertRow } from '../pending';
import type { OutboxItem } from '../outbox';

const item = (over: Partial<OutboxItem>): OutboxItem => ({
  id: 'w1', userId: 1, kind: 'rider-delivery', method: 'PATCH', url: '', body: {},
  label: '', createdAt: 0, attempts: 0, status: 'pending', ...over,
});

const orders = [
  { id: 1, status: 'Processing', delivery_status: 'Pending' },
  { id: 2, status: 'Processing', delivery_status: 'Pending' },
];

test('a waiting delivery shows as delivered on its own order only', () => {
  const out = overlayUpdates(orders, [item({
    refId: 2, preview: { status: 'Delivered', delivery_status: 'Delivered' },
  })], 'rider-delivery');
  expect(out[0]).toBe(orders[0]);
  expect(out[1]).toMatchObject({ status: 'Delivered', _pending: 'waiting', _outboxId: 'w1' });
});

test('a refused change is flagged but does not pretend to be saved', () => {
  const out = overlayUpdates(orders, [item({
    refId: 1, status: 'failed', preview: { status: 'Delivered' },
  })], 'rider-delivery');
  expect(out[0]).toMatchObject({ status: 'Processing', _pending: 'failed' });
});

test('changes of another kind are ignored', () => {
  const out = overlayUpdates(orders, [item({ refId: 1, kind: 'admin-order-update' })], 'rider-delivery');
  expect(out).toBe(orders);
});

test('orders created offline get negative ids, newest first', () => {
  const rows = pendingCreations<{ id: number; total_price: number }>([
    item({ id: 'a', kind: 'customer-order', preview: { total_price: 100 } }),
    item({ id: 'b', kind: 'customer-order', preview: { total_price: 200 } }),
  ], 'customer-order');
  expect(rows.map((r) => [r.id, r.total_price, r._outboxId])).toEqual([[-2, 200, 'b'], [-1, 100, 'a']]);
});

test('upsertRow replaces a known row and adds a new one on top', () => {
  expect(upsertRow(orders, { id: 2, status: 'Delivered' })[1]).toMatchObject({ id: 2, status: 'Delivered' });
  expect(upsertRow(orders, { id: 3 }).map((o) => o.id)).toEqual([3, 1, 2]);
  expect(upsertRow(orders, null)).toBe(orders);
});
