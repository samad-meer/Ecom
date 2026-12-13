import React, { useCallback, createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authService } from '../services/authService';
import { registerForPushNotificationsAsync, sendPushTokenToBackend } from '../services/notificationService';
import { startRiderTracking, stopRiderTracking, stopRiderTrackingForLogout } from '../services/locationService';
import { identifyUser } from '../services/crashReporting';
import { clearCache, setCacheUser } from '../offline/cache';
import { setOutboxUser } from '../offline/outbox';
import { flushEvents, setEventsUser } from '../services/activityEvents';
import { UNREADABLE_REPLY } from '../components/ui';

/**
 * Tell the offline store whose data it is holding. Called just BEFORE `user`
 * changes, not in an effect after: screens read their saved copy while they
 * first render, which is before any effect here would have run.
 */
const pointOfflineStoreAt = (userId: number | null) => {
  setCacheUser(userId);
  setOutboxUser(userId);
  setEventsUser(userId);
};

interface User {
  id: number;
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  user_type?: 'customer' | 'delivery_boy' | 'staff' | 'admin';
  phone_number?: string;
  address?: string;
  /** This user's own map pin. Numbers, not strings — UserSerializer sets
   *  coerce_to_string=False for both. Null until one has been dropped. */
  customer_latitude?: number | null;
  customer_longitude?: number | null;
  /** What an admin's work place is called when its location is shared. Empty
   *  until set; callers fall back to the business name. */
  work_place_label?: string;
  is_available?: boolean;
  vehicle_type?: string;
  vehicle_number?: string;
  is_staff?: boolean;
  can_print_receipt?: boolean;
  can_share_receipt?: boolean;
  can_view_customer_history?: boolean;
  account_balance?: string;
  // Staff / rider HR fields
  employee_id?: string;
  designation?: string;
  department?: string;
  emergency_contact?: string;
  cnic_number?: string;
  date_of_birth?: string;
  date_of_joining?: string;
  salary?: string;
  remarks?: string;
}

/**
 * Error thrown by `register` carrying DRF's per-field validation messages
 * (e.g. { username: 'A user with that username already exists.' }) so the
 * form can show each message against the field that caused it.
 */
export interface AuthError extends Error {
  fieldErrors?: Record<string, string>;
}

/** Flatten a DRF error body into { field: 'first message' }. */
/**
 * Turn a raw API failure into something a customer can act on.
 *
 * SimpleJWT answers an expired or missing session with "Given token not valid
 * for any token type", which told a customer staring at the SIGN-UP form that
 * some token was wrong — about an account they did not yet have.
 */
const humanise = (message: string): string => {
  const raw = (message || '').toLowerCase();
  // First, because one engine words a parse failure as "Unexpected token …
  // is not valid JSON", which the session check below would claim.
  if (UNREADABLE_REPLY.test(raw)) {
    return 'The server sent a reply the app could not read. Please try again in a moment.';
  }
  if (raw.includes('token') && (raw.includes('not valid') || raw.includes('expired'))) {
    return 'Your session has expired. Please sign in again.';
  }
  if (raw.includes('no active account')) {
    return 'Wrong username or password.';
  }
  if (raw.includes('network request failed') || raw.includes('failed to fetch')) {
    return 'Cannot reach the server. Check your connection and try again.';
  }
  if (raw.includes('request timeout')) {
    // The server sleeps when nobody has used it for a while and can take most
    // of a minute to wake, so a timeout is as likely that as a bad signal.
    return 'The server took too long to answer. Please try again.';
  }
  return message;
};

const parseFieldErrors = (raw: string): Record<string, string> | undefined => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;

  const result: Record<string, string> = {};
  Object.entries(data as Record<string, unknown>).forEach(([field, value]) => {
    const message = Array.isArray(value) ? value[0] : value;
    if (message != null) result[field] = String(message);
  });
  return Object.keys(result).length ? result : undefined;
};

interface AuthContextType {
  /** Drop a stale error raised by some other screen. */
  clearError: () => void;
  user: User | null;
  token: string | null;
  /** True only while an auth request is in flight — drives inline button spinners. */
  isLoading: boolean;
  /** True only during the initial session restore — drives the splash screen. */
  isBootstrapping: boolean;
  login: (credentials: any) => Promise<void>;
  loginWithGoogle: (googleAccessToken: string) => Promise<void>;
  register: (userData: any) => Promise<void>;
  updateProfile: (userData: any) => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  error: string | null;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  isLoading: false,
  isBootstrapping: true,
  login: async () => {},
  loginWithGoogle: async () => {},
  register: async () => {},
  updateProfile: async () => {},
  refreshProfile: async () => {},
  logout: async () => {},
  clearError: () => {},
  error: null,
});


export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // Kept separate on purpose: `isBootstrapping` swaps the whole navigator for the
  // splash screen, so an in-flight login/register must NOT use it — doing so
  // unmounts the auth screens and wipes everything the user typed.
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // `error` is shared by login, register, profile updates and Google
  // sign-in, and nothing cleared it between screens — so a session that
  // expired during a profile save greeted the next person to open Sign Up.
  const clearError = useCallback(() => setError(null), []);
  const lastProfileRefreshRef = useRef<number>(0);

  const syncProfile = useCallback(async (accessToken: string, force = false) => {
    const now = Date.now();
    if (!force && now - lastProfileRefreshRef.current < 5000) return;
    lastProfileRefreshRef.current = now;
    try {
      const freshUser = await authService.getProfile(accessToken);
      setUser(prev =>
        prev && JSON.stringify(prev) === JSON.stringify(freshUser) ? prev : freshUser
      );
      await AsyncStorage.setItem('auth_user', JSON.stringify(freshUser));
    } catch {
      // Keep cached profile if offline or transiently unreachable.
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const activeToken = (await AsyncStorage.getItem('auth_token')) || token;
    if (!activeToken) return;
    await syncProfile(activeToken, true);
  }, [token, syncProfile]);

  useEffect(() => {
    loadStorageData();
  }, []);

  // Re-sync dynamic staff/rider permissions whenever the app returns to foreground.
  useEffect(() => {
    if (!token) return;
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        void syncProfile(token, false);
      }
    });
    return () => sub.remove();
  }, [token, syncProfile]);

  // Tag crash reports with whoever is signed in. Derived from `user` rather
  // than called at each login/logout site, so it can never disagree with the
  // state it is meant to describe.
  useEffect(() => {
    identifyUser(user ? { id: user.id, username: user.username } : null);
  }, [user]);

  useEffect(() => {
    if (user) {
      registerForPushNotificationsAsync().then(token => {
        if (token) sendPushTokenToBackend(token);
      });
    }
  }, [user]);

  // Location sharing is rider-only. The else branch matters as much as the if:
  // without it, an admin signing in on a phone a rider used would keep the
  // background service alive under the wrong account. A session restored from
  // storage sets `user` too, so tracking resumes on cold boot for free.
  useEffect(() => {
    if (user?.user_type !== 'delivery_boy') {
      stopRiderTracking();
      return;
    }
    startRiderTracking({ prompt: true });
    return () => { stopRiderTracking(); };
  }, [user?.id, user?.user_type]);

  const loadStorageData = async () => {
    try {
      const storedToken = await AsyncStorage.getItem('auth_token');
      const storedUser = await AsyncStorage.getItem('auth_user');
      
      if (storedToken && storedUser) {
        const restored = JSON.parse(storedUser);
        pointOfflineStoreAt(restored?.id ?? null);
        setToken(storedToken);
        setUser(restored);
        void syncProfile(storedToken, true);
      }
    } catch (e) {
      console.error('Failed to load auth data', e);
    } finally {
      setIsBootstrapping(false);
    }
  };

  const login = async (credentials: any) => {
    console.log('🔐 Starting login process...');
    setIsLoading(true);
    setError(null);
    try {
      console.log('📡 Calling authService.login...');
      const data = await authService.login(credentials);
      const accessToken = data.access;
      
      console.log('✅ Login successful, saving token...');
      setToken(accessToken);
      await AsyncStorage.setItem('auth_token', accessToken);
      if (data.refresh) await AsyncStorage.setItem('refresh_token', data.refresh);

      // Fetch user profile
      console.log('👤 Fetching user profile...');
      const userProfile = await authService.getProfile(accessToken);
      console.log('✅ Profile fetched:', userProfile.username, 'Type:', userProfile.user_type);
      pointOfflineStoreAt(userProfile.id);
      setUser(userProfile);
      await AsyncStorage.setItem('auth_user', JSON.stringify(userProfile));
      
      console.log('✅ Login complete!');
    } catch (e: any) {
      console.error('❌ Login error:', e);
      let message = 'Login failed';
      try {
        const errorData = JSON.parse(e.message);
        message = errorData.detail || Object.values(errorData)[0] || message;
      } catch {
        message = e.message;
      }
      // The same words in the banner and in the "Login Failed" box: the box
      // used to show the raw text the banner had already put into plain words.
      const shown = humanise(message as string);
      setError(shown);
      throw new Error(shown);
    } finally {
      console.log('🔓 Setting isLoading to false');
      setIsLoading(false);
    }
  };

  const register = async (userData: any) => {
    setIsLoading(true);
    setError(null);
    try {
      await authService.register(userData);
      // Automatically login after register or ask user to login?
      // For now, let's ask user to login or just auto-login.
      // Implementing auto-login:
      await login({
        email: userData.email, // Assuming username is email or we use email for login
        username: userData.username, // Depending on backend
        password: userData.password
      });
    } catch (e: any) {
      const fieldErrors = parseFieldErrors(e.message);
      const message = fieldErrors
        ? Object.values(fieldErrors)[0]
        : e.message || 'Registration failed';
      setError(humanise(message));
      const authError: AuthError = new Error(message);
      authError.fieldErrors = fieldErrors;
      throw authError;
    } finally {
      setIsLoading(false);
    }
  };

  const updateProfile = async (userData: any) => {
    setIsLoading(true);
    setError(null);
    try {
      if (!token) throw new Error('No token found');
      const updatedUser = await authService.updateProfile(token, userData);
      setUser(updatedUser);
      await AsyncStorage.setItem('auth_user', JSON.stringify(updatedUser));
    } catch (e: any) {
      let message = 'Update failed';
      try {
        const errorData = JSON.parse(e.message);
        message = errorData.detail || Object.values(errorData)[0] || message;
      } catch {
        message = e.message;
      }
      setError(humanise(message as string));
      throw new Error(message as string);
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithGoogle = async (googleAccessToken: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await authService.googleLogin(googleAccessToken);
      const accessToken = data.access;
      setToken(accessToken);
      await AsyncStorage.setItem('auth_token', accessToken);
      if (data.refresh) await AsyncStorage.setItem('refresh_token', data.refresh);
      const userProfile = await authService.getProfile(accessToken);
      pointOfflineStoreAt(userProfile.id);
      setUser(userProfile);
      await AsyncStorage.setItem('auth_user', JSON.stringify(userProfile));
    } catch (e: any) {
      let message = 'Google sign-in failed';
      try {
        const errorData = JSON.parse(e.message);
        message = errorData.error || errorData.detail || message;
      } catch {
        message = e.message;
      }
      setError(humanise(message));
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    // Before the tokens go: the final flush of queued pings still has to
    // authenticate, and leftover fixes would otherwise be filed under whoever
    // signs in next. Kept in its own try so a failure here cannot skip the
    // multiRemove below and leave the user apparently logged in.
    try {
      await stopRiderTrackingForLogout();
    } catch (e) {
      console.error('Stop tracking failed', e);
    }
    // Same reason: searches and errors waiting on the phone are filed under
    // this account, so they go while it can still sign the request. Brief.
    await Promise.race([flushEvents(), new Promise((resolve) => setTimeout(resolve, 4000))]);
    try {
      await AsyncStorage.multiRemove(['auth_token', 'refresh_token', 'auth_user']);
      // Saved copies of this user's data go. Their unsent changes stay on the
      // phone, filed under their id, and are sent when they next sign in.
      clearCache();
      pointOfflineStoreAt(null);
      setToken(null);
      setUser(null);
    } catch (e) {
      console.error('Logout failed', e);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, isBootstrapping, login, loginWithGoogle, register, updateProfile, refreshProfile, logout, error, clearError }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
