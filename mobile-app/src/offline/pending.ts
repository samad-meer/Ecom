import { useEffect, useMemo, useRef } from 'react';
import { onWriteSynced, OutboxItem, OutboxKind, useOutbox } from './outbox';

/**
 * Lists show what the server last said. A change still waiting on the phone
 * is not in that yet, so without this a rider who delivered an order offline
 * would see it back under "To deliver", and a customer would not see the
 * order they just placed.
 *
 * Every row touched by a waiting write gets `_pending`:
 *   'waiting' — saved on the phone, will be sent (its fields are shown as if
 *               already saved);
 *   'failed'  — the server refused it (shown as the server has it, flagged).
 */
export type PendingFlag = 'waiting' | 'failed';
export type WithPending<T> = T & { _pending?: PendingFlag; _outboxId?: string };

/** Lay waiting changes (PATCHes) of `kind` over the rows they belong to. */
export function overlayUpdates<T extends { id: number }>(
  rows: T[],
  items: OutboxItem[],
  kind: OutboxKind,
): WithPending<T>[] {
  const relevant = items.filter((it) => it.kind === kind && it.refId != null);
  if (!relevant.length) return rows;
  return rows.map((row) => {
    const mine = relevant.filter((it) => it.refId === row.id);
    if (!mine.length) return row;
    return mine.reduce<WithPending<T>>((acc, it) => (
      it.status === 'failed'
        ? { ...acc, _pending: acc._pending ?? 'failed', _outboxId: it.id }
        : { ...acc, ...(it.preview ?? (it.body as object)), _pending: 'waiting', _outboxId: it.id }
    ), row);
  });
}

/**
 * Rows for things created on the phone that the server does not have yet
 * (new orders), newest first. They have no server id, so each gets a negative
 * one that cannot clash with a real row.
 */
export function pendingCreations<T>(items: OutboxItem[], kind: OutboxKind): WithPending<T>[] {
  return items
    .filter((it) => it.kind === kind && it.preview)
    .map((it, index) => ({
      ...(it.preview as T),
      id: -(index + 1),
      _pending: it.status === 'failed' ? 'failed' : 'waiting',
      _outboxId: it.id,
    }) as WithPending<T>)
    .reverse();
}

/**
 * A server list with this phone's waiting changes laid over it.
 *
 * `onSynced` runs the moment one of them reaches the server, with the server's
 * answer, before the overlay is removed, so a screen can fold the answer into
 * its list without the row flicking back to its old state in between.
 */
export function useWithPending<T extends { id: number }>(
  rows: T[],
  kinds: { update?: OutboxKind; create?: OutboxKind },
  onSynced?: (item: OutboxItem, data: unknown) => void,
): WithPending<T>[] {
  const outbox = useOutbox();
  const latest = useRef(onSynced);
  useEffect(() => { latest.current = onSynced; });

  const { update, create } = kinds;
  useEffect(() => onWriteSynced((item, data) => {
    if (item.kind === update || item.kind === create) latest.current?.(item, data);
  }), [update, create]);

  return useMemo(() => {
    const updated = update ? overlayUpdates(rows, outbox, update) : rows;
    return create ? [...pendingCreations<T>(outbox, create), ...updated] : updated;
  }, [rows, outbox, update, create]);
}

/** Fold a server answer for one row into a list: replace it, or add it on top. */
export function upsertRow<T extends { id: number }>(rows: T[], fresh: unknown): T[] {
  const row = fresh as T | null;
  if (!row || typeof row !== 'object' || typeof row.id !== 'number') return rows;
  return rows.some((r) => r.id === row.id)
    ? rows.map((r) => (r.id === row.id ? { ...r, ...row } : r))
    : [row, ...rows];
}
