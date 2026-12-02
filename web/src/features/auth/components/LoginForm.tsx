"use client";

import { ApiError } from "@/lib/api/client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { User, Lock, LogIn, Eye, EyeOff, AlertCircle, ArrowRight } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Button, Input } from "@/components/ui";
import type { UserProfile } from "@/lib/types";
import { AuthShell } from "./AuthShell";
import { GoogleDivider, GoogleSignInButton } from "./GoogleSignInButton";

/**
 * Turn a login failure into something true.
 *
 * A browser reports an unreachable or CORS-blocked API as a bare TypeError with
 * no status, which is indistinguishable from a network outage — and is exactly
 * what a dead backend looks like from here.
 */
function describeLoginFailure(error: unknown): string {
  const status = error instanceof ApiError ? error.status : 0;

  if (status === 401 || status === 400) return "Invalid username or password.";
  if (status === 403) return "This account is not allowed to sign in here.";
  if (status === 404) {
    return "The server is not responding correctly (404). The API may be down — contact support.";
  }
  if (status >= 500) return "The server had a problem. Please try again shortly.";
  return "Cannot reach the server. Check your connection, or the API may be down.";
}

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Same destination rules whether the user signed in with a password or Google. */
  const goAfterLogin = (profile: UserProfile | null) => {
    if (next !== "/") {
      router.push(next);
    } else {
      router.push(profile?.is_staff ? "/manage/orders" : "/");
    }
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      goAfterLogin(await login(username, password));
    } catch (e) {
      // Every failure used to be reported as bad credentials, which sent people
      // hunting for a password when the real problem was that the API was not
      // answering at all. A wrong password is a 401; anything else is not.
      setError(describeLoginFailure(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to continue to Century Sip">
      <form onSubmit={submit} className="space-y-4">
        <Input
          label="Username"
          icon={<User size={18} />}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="username"
          autoComplete="username"
          required
        />

        <div>
          <label className="label">Password</label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mist/40">
              <Lock size={18} />
            </span>
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
              className="input pl-11 pr-11 w-full"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/40 hover:text-mist transition"
              tabIndex={-1}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        <Button type="submit" loading={loading} fullWidth className="h-11 text-sm font-semibold shadow-glow">
          <LogIn size={17} /> Sign in
        </Button>
      </form>

      <GoogleDivider />

      <GoogleSignInButton
        label="Sign in with Google"
        disabled={loading}
        onAuthenticated={goAfterLogin}
        onError={(msg) => setError(msg || null)}
      />

      <div className="mt-6 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
        <span className="text-mist/60">New to Century Sip?</span>
        <Link
          href="/register"
          className="inline-flex items-center gap-1 font-semibold text-wave hover:text-sky-300 transition"
        >
          Create account <ArrowRight size={14} />
        </Link>
      </div>
    </AuthShell>
  );
}
