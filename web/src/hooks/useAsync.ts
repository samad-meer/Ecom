"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { readSaved, writeSaved } from "@/lib/savedPages";
import { ApiError } from "@/lib/api/client";
import { reportShownError } from "@/lib/events";

export { clearSavedPages } from "@/lib/savedPages";

interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  setData: Dispatch<SetStateAction<T | null>>;
}

interface AsyncOptions {
  /**
   * Keep the last answer in this browser under this name, so the page opens
   * with what it showed last time (no skeleton for the whole round trip to the
   * server) and swaps in the fresh answer when it arrives. The deps are added
   * to the name, so each filter keeps its own copy. Cleared on logout.
   */
  cacheKey?: string;
}

/**
 * Runs an async function on mount (and whenever `deps` change), tracking
 * loading/error state and guarding against setting state after unmount.
 */
export function useAsync<T>(
  fn: () => Promise<T>,
  deps: unknown[] = [],
  options: AsyncOptions = {}
): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const shownKey = useRef<string | null>(null);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const key = options.cacheKey ? `${options.cacheKey}:${JSON.stringify(deps)}` : null;

  useEffect(() => {
    let active = true;
    // The saved copy is only for arriving at a page or a new filter. A reload
    // keeps whatever is on screen, which may be newer than the saved copy.
    const saved = key && key !== shownKey.current ? readSaved<T>(key) : undefined;
    shownKey.current = key;
    if (saved !== undefined) {
      setData(saved);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    fn()
      .then((d) => {
        if (!active) return;
        setData(d);
        if (key) writeSaved(key, d);
      })
      .catch((e) => {
        if (!active) return;
        const message = e instanceof Error ? e.message : "Something went wrong.";
        setError(message);
        // A page that could not load reaches the activity log. Not a lapsed
        // sign-in: that sends the person to the sign-in page, as it should.
        if (!(e instanceof ApiError && e.status === 401)) {
          reportShownError(`Could not load: ${message}`, "screen_error");
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, loading, error, reload, setData };
}
