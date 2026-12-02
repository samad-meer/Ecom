/**
 * Pages' last answers, kept in this browser so a page opens with what it
 * showed last time instead of a skeleton (see useAsync's `cacheKey`).
 * Cleared whenever the login is (tokenStore.clear), so the next person to sign
 * in on this browser never sees the previous person's data.
 */

const PREFIX = "saved-page:v1:";
const MAX_SAVED_CHARS = 1_500_000;

export function readSaved<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

export function writeSaved(key: string, value: unknown) {
  try {
    const raw = JSON.stringify(value);
    if (raw.length <= MAX_SAVED_CHARS) localStorage.setItem(PREFIX + key, raw);
  } catch {
    // Storage full or blocked: the page simply opens without a saved copy.
  }
}

/** Forget every saved page. Called on logout, so the next person sees nothing. */
export function clearSavedPages() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Nothing more to do.
  }
}
