"use client";

import * as React from "react";

export const CSRF_COOKIE_NAME = "fogroute_csrf";
export const CSRF_HEADER_NAME = "x-fogroute-csrf";

export interface AuthUserSummary {
  userId: string;
  email?: string;
  username?: string;
  provider: string;
}

export interface AuthSessionState {
  loading: boolean;
  authenticated: boolean;
  authConfigured: boolean;
  dataMode: "local" | "aws";
  expired: boolean;
  canRefresh: boolean;
  user: AuthUserSummary | null;
}

interface AuthContextValue extends AuthSessionState {
  reloadSession: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  signIn: (returnTo?: string) => void;
  signOut: () => Promise<void>;
}

const DEFAULT_STATE: AuthSessionState = {
  loading: true,
  authenticated: false,
  authConfigured: false,
  dataMode: "local",
  expired: false,
  canRefresh: false,
  user: null,
};

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function getCsrfTokenFromDocument(): string | null {
  if (typeof document === "undefined") return null;
  const pairs = document.cookie ? document.cookie.split(";") : [];
  for (const part of pairs) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== CSRF_COOKIE_NAME) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function buildCsrfHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const token = getCsrfTokenFromDocument();
  if (token) {
    headers.set(CSRF_HEADER_NAME, token);
  }
  return headers;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<AuthSessionState>(DEFAULT_STATE);

  const attemptRefresh = React.useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "same-origin",
        headers: buildCsrfHeaders(),
      });
      if (!res.ok) return false;
      const json = (await res.json()) as {
        ok: boolean;
        data?: { authenticated: boolean; user: AuthUserSummary | null };
      };
      if (json.ok && json.data?.authenticated) {
        setState((prev) => ({
          ...prev,
          loading: false,
          authenticated: true,
          expired: false,
          user: json.data?.user ?? null,
        }));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const fetchSessionSnapshot = React.useCallback(async (): Promise<AuthSessionState> => {
    try {
      const res = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) {
        return { ...DEFAULT_STATE, loading: false };
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: Omit<AuthSessionState, "loading">;
      };
      if (!json.ok || !json.data) {
        return { ...DEFAULT_STATE, loading: false };
      }

      if (json.data.expired && json.data.canRefresh) {
        const refreshRes = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          headers: buildCsrfHeaders(),
        });
        if (refreshRes.ok) {
          const refreshJson = (await refreshRes.json()) as {
            ok: boolean;
            data?: { authenticated: boolean; user: AuthUserSummary | null };
          };
          if (refreshJson.ok && refreshJson.data?.authenticated) {
            return {
              loading: false,
              authenticated: true,
              authConfigured: json.data.authConfigured,
              dataMode: json.data.dataMode,
              expired: false,
              canRefresh: json.data.canRefresh,
              user: refreshJson.data.user ?? null,
            };
          }
        }
      }

      return {
        loading: false,
        authenticated: json.data.authenticated,
        authConfigured: json.data.authConfigured,
        dataMode: json.data.dataMode,
        expired: json.data.expired,
        canRefresh: json.data.canRefresh,
        user: json.data.user,
      };
    } catch {
      return { ...DEFAULT_STATE, loading: false };
    }
  }, []);

  const reloadSession = React.useCallback(async () => {
    const nextState = await fetchSessionSnapshot();
    setState(nextState);
  }, [fetchSessionSnapshot]);

  React.useEffect(() => {
    let cancelled = false;
    fetchSessionSnapshot().then((nextState) => {
      if (!cancelled) {
        setState(nextState);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchSessionSnapshot]);

  const signIn = React.useCallback((returnTo?: string) => {
    if (typeof window === "undefined") return;
    const targetPath =
      returnTo ?? `${window.location.pathname}${window.location.search}`;
    const loginUrl = new URL("/api/auth/login", window.location.origin);
    loginUrl.searchParams.set("returnTo", targetPath);
    window.location.assign(loginUrl.toString());
  }, []);

  const signOut = React.useCallback(async () => {
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: buildCsrfHeaders(),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { loggedOut: boolean; cognitoLogoutUrl?: string | null };
      };
      setState((prev) => ({
        ...prev,
        loading: false,
        authenticated: false,
        expired: false,
        canRefresh: false,
        user: null,
      }));
      if (json.ok && json.data?.cognitoLogoutUrl) {
        window.location.assign(json.data.cognitoLogoutUrl);
      }
    } catch {
      setState((prev) => ({
        ...prev,
        authenticated: false,
        user: null,
      }));
    }
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      ...state,
      reloadSession,
      refreshSession: attemptRefresh,
      signIn,
      signOut,
    }),
    [state, reloadSession, attemptRefresh, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthSession(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    return {
      ...DEFAULT_STATE,
      loading: false,
      reloadSession: async () => {},
      refreshSession: async () => false,
      signIn: () => {},
      signOut: async () => {},
    };
  }
  return ctx;
}
