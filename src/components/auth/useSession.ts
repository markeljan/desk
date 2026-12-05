"use client";

import { useCallback, useEffect, useState } from "react";

export interface DeskSession {
  mode: "live" | "guest";
  reason: string;
  user: { login: string; name: string | null; avatarUrl: string | null } | null;
  loginAvailable: boolean;
  loginRequired: boolean;
}

/** Reads GET /api/auth/session; the server decides live vs safe fallback per request. */
export function useSession() {
  const [session, setSession] = useState<DeskSession | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<DeskSession>) : null))
      .then((data) => {
        if (!cancelled && data) setSession(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    window.location.href = `/api/auth/github?returnTo=${encodeURIComponent(returnTo)}`;
  }, []);

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      // Every pane re-reads from the guest (safe fallback) store.
      window.location.reload();
    }
  }, []);

  return { session, signIn, signOut, signingOut };
}
