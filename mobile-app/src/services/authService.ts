import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from '../constants/config';
import { noteServedFromCache, noteServedFromNetwork, readCached, saveCached } from '../offline/cache';
import { isNetworkError, isOnline, RequestTimeout } from '../offline/network';
import { CLIENT_HEADER } from './clientInfo';

// Lets the server's activity log tell the app from the website, and which
// build on which phone.
const withClientHeader = (headers?: HeadersInit): HeadersInit => {
  if (headers instanceof Headers) {
    const copy = new Headers(headers);
    copy.set('X-Client', CLIENT_HEADER);
    return copy;
  }
  if (Array.isArray(headers)) return [...headers, ['X-Client', CLIENT_HEADER]];
  return { 'X-Client': CLIENT_HEADER, ...(headers || {}) };
};

/**
 * fetch that gives up after `timeoutMs`. React Native's own fetch never does:
 * on a weak signal a request can hang for minutes with the screen spinning.
 */
export const fetchWithDeadline = async (url: string, init: RequestInit, timeoutMs: number) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // A caller's own signal still cancels the request.
  const outer = init.signal;
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener?.('abort', () => controller.abort());
  try {
    return await fetch(url, { ...init, headers: withClientHeader(init.headers), signal: controller.signal });
  } catch (error: any) {
    if (error?.name === 'AbortError') throw new RequestTimeout();
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The shared host now and then answers with a 500, a 502 or its own error
 * page, and the same request works a second later. Given such an answer, ask
 * up to twice more before it counts as a failure.
 *
 * Only for requests that are safe to repeat: reads, and a sign-in. A write
 * that may already have been recorded is never sent again from here.
 */
export const retryServerErrors = async (
  res: Response,
  again: () => Promise<Response>,
): Promise<Response> => {
  for (const wait of [600, 1500]) {
    if (res.status < 500) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    res = await again();
  }
  return res;
};

/** With a saved copy to fall back on, there is no point waiting long. */
const READ_TIMEOUT_WITH_COPY_MS = 12000;
const READ_TIMEOUT_MS = 25000;
const WRITE_TIMEOUT_MS = 30000;

const fromCopy = (entry: { body: string; savedAt: number }) => {
  noteServedFromCache(entry.savedAt);
  return new Response(entry.body, {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'X-Saved-Copy': String(entry.savedAt) },
  });
};

/**
 * A GET that keeps its last good answer on the phone (see offline/cache.ts).
 *
 *   - Offline with a saved copy: the copy, at once, without trying the network.
 *   - Online: the server's answer, saved for next time. If the server cannot
 *     be reached, times out, or fails with a 5xx, the saved copy instead.
 *   - No saved copy: exactly what the server (or the network) said.
 *
 * `send` makes the actual request and must honour the timeout it is given.
 */
export const readThroughCache = async (
  url: string,
  send: (timeoutMs: number) => Promise<Response>,
): Promise<Response> => {
  const copy = readCached(url);
  if (copy && !isOnline()) return fromCopy(copy);
  let res: Response;
  try {
    res = await send(copy ? READ_TIMEOUT_WITH_COPY_MS : READ_TIMEOUT_MS);
  } catch (error) {
    if (copy && isNetworkError(error)) return fromCopy(copy);
    throw error;
  }
  if (res.status >= 500 && copy) return fromCopy(copy);
  if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return res;

  // Read once and hand back a fresh Response, so the body can be both saved
  // here and read by the caller.
  const text = await res.text();
  saveCached(url, text);
  noteServedFromNetwork();
  return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
};

const fetchWithTimeout = async (url: string, options: RequestInit, timeout = 30000) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timeoutId);
    return response;
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error('Request timeout - please check your network connection');
    }
    throw error;
  }
};

// ── Token storage keys ───────────────────────────────────────────────────────
const ACCESS_KEY = 'auth_token';
const REFRESH_KEY = 'refresh_token';

/** Decode a base64url string (JWT parts) without relying on atob being present. */
const decodeBase64Url = (input: string): string => {
  let s = input.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  if (typeof atob === 'function') {
    try { return atob(s); } catch { /* fall through to manual decode */ }
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let buffer = 0, bits = 0;
  for (const ch of s) {
    if (ch === '=') break;
    const idx = chars.indexOf(ch);
    if (idx === -1) continue;
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) { bits -= 8; output += String.fromCharCode((buffer >> bits) & 0xff); }
  }
  return output;
};

/** True if the JWT is missing/expired (with a small clock-skew buffer). */
const isAccessExpired = (token: string, skewSeconds = 60): boolean => {
  try {
    const payload = JSON.parse(decodeBase64Url(token.split('.')[1]));
    if (!payload.exp) return false;
    return Date.now() / 1000 >= payload.exp - skewSeconds;
  } catch {
    return true; // unparseable → force a refresh
  }
};

/**
 * Exchange the stored refresh token for a new access token (and a rotated
 * refresh token). On failure the session is cleared. Returns the new access
 * token, or null if the user must log in again.
 */
const doRefresh = async (): Promise<string | null> => {
  const refresh = await AsyncStorage.getItem(REFRESH_KEY);
  if (!refresh) return null;
  try {
    const res = await fetchWithDeadline(`${API_URL}/auth/token/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
    }, 20000);
    if (!res.ok) {
      // Refresh token expired/blacklisted → end the session.
      await AsyncStorage.multiRemove([ACCESS_KEY, REFRESH_KEY]);
      return null;
    }
    const data = await res.json();
    await AsyncStorage.setItem(ACCESS_KEY, data.access);
    // Rotation returns a new refresh token — persist it so the 90-day window slides.
    if (data.refresh) await AsyncStorage.setItem(REFRESH_KEY, data.refresh);
    return data.access;
  } catch (error) {
    console.error('Token refresh failed:', error);
    return null;
  }
};

let refreshing: Promise<string | null> | null = null;

/**
 * Refresh, but only once at a time. The refresh token rotates on use, so two
 * screens refreshing together would burn each other's token and sign the user
 * out. Everyone who asks while one is in flight gets that same answer.
 */
export const refreshAccessToken = (): Promise<string | null> => {
  if (!refreshing) {
    refreshing = doRefresh().finally(() => { refreshing = null; });
  }
  return refreshing;
};

/**
 * fetch with the login attached. A token can be refused by the server even
 * though its own expiry has not passed (the signing key changed, or it was
 * revoked), and the screens then all fail at once. So a 401 refreshes the
 * token and tries once more before giving up.
 *
 * Reads (GET) also go through the phone's saved copies, so they still answer
 * offline; see readThroughCache.
 */
export const authedFetch = async (
  url: string,
  init: RequestInit = {},
  timeoutMs?: number,
): Promise<Response> => {
  const method = (init.method || 'GET').toUpperCase();
  if (method !== 'GET') return sendAuthed(url, init, timeoutMs ?? WRITE_TIMEOUT_MS);
  if (timeoutMs) return readThroughCache(url, () => sendAuthed(url, init, timeoutMs));
  return readThroughCache(url, (t) => sendAuthed(url, init, t));
};

const sendAuthed = async (url: string, init: RequestInit, timeoutMs: number): Promise<Response> => {
  const send = (token: string | null) => fetchWithDeadline(url, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` },
  }, timeoutMs);
  let token = await getAuthToken();
  let res = await send(token);
  if (res.status === 401) {
    const fresh = await refreshAccessToken();
    if (fresh) { token = fresh; res = await send(fresh); }
  }
  // Reads are safe to repeat; writes are never retried.
  const method = (init.method || 'GET').toUpperCase();
  return method === 'GET' ? retryServerErrors(res, () => send(token)) : res;
};

/**
 * Get a valid access token, transparently refreshing it if it has expired.
 * Used by every authenticated request, so users stay logged in as long as the
 * (sliding) refresh token is alive — no manual re-login for active users.
 */
export const getAuthToken = async (): Promise<string | null> => {
  try {
    const access = await AsyncStorage.getItem(ACCESS_KEY);
    if (!access) return null;
    if (isAccessExpired(access)) {
      return await refreshAccessToken();
    }
    return access;
  } catch (error) {
    console.error('Error getting auth token:', error);
    return null;
  }
};

export const authService = {
  async register(userData: any) {
    console.log('🔵 Registering user to:', `${API_URL}/auth/register/`);
    const response = await fetchWithTimeout(`${API_URL}/auth/register/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(userData),
    });
    
    const data = await response.json();
    if (!response.ok) {
      throw new Error(JSON.stringify(data));
    }
    return data;
  },

  async login(credentials: any) {
    console.log('🔵 Logging in to:', `${API_URL}/auth/login/`);
    try {
      // Signing in changes nothing on the server, so it is safe to ask again
      // when the host stumbles.
      const send = () => fetchWithTimeout(`${API_URL}/auth/login/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(credentials),
      });
      const response = await retryServerErrors(await send(), send);

      const data = await response.json();
      console.log('✅ Login response:', response.status);
      
      if (!response.ok) {
        console.log('❌ Login failed:', data);
        throw new Error(JSON.stringify(data));
      }
      return data;
    } catch (error: any) {
      console.error('❌ Login error:', error.message);
      throw error;
    }
  },

  async getProfile(token: string) {
    console.log('🔵 Fetching profile from:', `${API_URL}/auth/profile/`);
    try {
      const send = () => fetchWithTimeout(`${API_URL}/auth/profile/`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      const response = await retryServerErrors(await send(), send);

      const data = await response.json();
      console.log('✅ Profile response:', response.status);
      
      if (!response.ok) {
        console.log('❌ Profile fetch failed:', data);
        throw new Error(JSON.stringify(data));
      }
      return data;
    } catch (error: any) {
      console.error('❌ Profile error:', error.message);
      throw error;
    }
  },

  async updateProfile(_token: string, userData: any) {
    // Always use a freshly-refreshed token so long sessions don't 401.
    const token = (await getAuthToken()) || _token;
    const response = await fetch(`${API_URL}/auth/profile/`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(userData),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(JSON.stringify(data));
    }
    return data;
  },

  async googleLogin(googleAccessToken: string) {
    const response = await fetchWithTimeout(`${API_URL}/auth/google/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: googleAccessToken }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(data));
    return data;
  },

  async changePassword(_token: string, oldPassword: string, newPassword: string) {
    const token = (await getAuthToken()) || _token;
    const response = await fetchWithTimeout(`${API_URL}/auth/change-password/`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(JSON.stringify(data));
    }
    return data;
  },
};
