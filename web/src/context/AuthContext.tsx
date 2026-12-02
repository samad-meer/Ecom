"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { authApi, tokenStore } from "@/lib/api";
import { clearSavedPages } from "@/lib/savedPages";
import type { RegisterPayload, UserProfile } from "@/lib/types";

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<UserProfile | null>;
  loginWithGoogle: (googleAccessToken: string) => Promise<UserProfile | null>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => void;
  refreshProfile: () => Promise<UserProfile | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (!tokenStore.access) {
      setUser(null);
      return null;
    }
    try {
      const profile = await authApi.profile();
      setUser(profile);
      return profile;
    } catch {
      setUser(null);
      tokenStore.clear();
      return null;
    }
  }, []);

  useEffect(() => {
    (async () => {
      await refreshProfile();
      setLoading(false);
    })();
  }, [refreshProfile]);

  // Keep dynamic permissions (such as can_print_receipt / can_share_receipt)
  // synchronized without forcing a log out when an admin toggles them.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let lastChecked = 0;
    const onFocus = () => {
      const now = Date.now();
      if (now - lastChecked < 5000 || !tokenStore.access) return;
      lastChecked = now;
      void refreshProfile();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshProfile]);

  const login = useCallback(
    async (username: string, password: string): Promise<UserProfile | null> => {
      const tokens = await authApi.login(username, password);
      // A fresh sign-in starts clean: pages saved under whoever used this
      // browser before must not flash up for this account.
      clearSavedPages();
      tokenStore.set(tokens.access, tokens.refresh);
      return refreshProfile();
    },
    [refreshProfile]
  );

  const loginWithGoogle = useCallback(
    async (googleAccessToken: string): Promise<UserProfile | null> => {
      const tokens = await authApi.google(googleAccessToken);
      // A fresh sign-in starts clean: pages saved under whoever used this
      // browser before must not flash up for this account.
      clearSavedPages();
      tokenStore.set(tokens.access, tokens.refresh);
      return refreshProfile();
    },
    [refreshProfile]
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      await authApi.register(payload);
      await login(payload.username, payload.password);
    },
    [login]
  );

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, loginWithGoogle, register, logout, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
