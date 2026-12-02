import { useSyncExternalStore } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

/**
 * Is the phone online?
 *
 * Starts as "yes" and only says "no" once the phone itself reports it. A wrong
 * "no" is the worse mistake: it would make the app serve saved data and hold
 * back writes while the network is actually fine.
 *
 * `isInternetReachable` is null while the phone is still checking; that counts
 * as online. Only a definite false counts as offline.
 */
let online = true;
const listeners = new Set<(online: boolean) => void>();

const fromState = (s: NetInfoState) => s.isConnected !== false && s.isInternetReachable !== false;

NetInfo.addEventListener((state) => {
  const next = fromState(state);
  if (next === online) return;
  online = next;
  listeners.forEach((fn) => {
    try { fn(next); } catch { /* one bad listener must not stop the others */ }
  });
});

export const isOnline = () => online;

/** Called with the new value whenever the phone goes on- or offline. */
export const subscribeOnline = (fn: (online: boolean) => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export const useOnline = () => useSyncExternalStore(subscribeOnline, isOnline);

/**
 * True for a failure that means "the request never got an answer": no signal,
 * the server could not be reached, or it took too long. These are the failures
 * worth answering from the saved copy, or worth queuing a write for. A refusal
 * from the server (400, 403 …) is NOT one of them: that is a real answer.
 */
export const isNetworkError = (error: unknown): boolean => {
  const message = String((error as any)?.message || error || '').toLowerCase();
  return (
    (error as any)?.name === 'AbortError'
    || message.includes('network request failed')
    || message.includes('network error')
    || message.includes('failed to fetch')
    || message.includes('timeout')
    || message.includes('timed out')
    || message.includes('aborted')
  );
};

/** Thrown when a request takes too long. Recognised by isNetworkError. */
export class RequestTimeout extends Error {
  constructor() {
    super('Request timeout - please check your network connection');
    this.name = 'AbortError';
  }
}
