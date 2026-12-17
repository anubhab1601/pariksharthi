'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { PublicAuthUser } from '@/lib/auth-backend';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authUser: PublicAuthUser | null;
  authToken: string | null;
  setAuthSession: (user: PublicAuthUser, token: string) => void;
  clearAuthSession: () => void;
  signOutUser: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Bearer token and authenticated user are held strictly in React memory (never localStorage/sessionStorage)
  const [authUser, setAuthUser] = useState<PublicAuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          cache: 'no-store',
          credentials: 'include',
        });
        if (active && res.ok) {
          const payload = (await res.json()) as {
            user?: PublicAuthUser;
            token?: string;
          };
          if (payload.user && payload.token) {
            setAuthUser(payload.user);
            setAuthToken(payload.token);
          }
        }
      } catch {
        // Ignore network errors during initial session restore
      } finally {
        if (active) setAuthReady(true);
      }
    })();

    void (async () => {
      try {
        const [{ onAuthStateChanged }, { auth }] = await Promise.all([
          import('firebase/auth'),
          import('@/lib/firebase'),
        ]);
        if (!active) return;
        unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
          if (active) setUser(firebaseUser);
        });
      } catch {
        // Ignore Firebase client auth init errors
      }
    })();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const setAuthSession = useCallback((nextUser: PublicAuthUser, nextToken: string) => {
    setAuthUser(nextUser);
    setAuthToken(nextToken);
  }, []);

  const clearAuthSession = useCallback(() => {
    setAuthUser(null);
    setAuthToken(null);
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthUser(null);
    setAuthToken(null);
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {});
    try {
      const [{ signOut }, { auth }] = await Promise.all([
        import('firebase/auth'),
        import('@/lib/firebase'),
      ]);
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
    } catch {
      // Ignore Firebase client signOut errors
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        authUser,
        authToken,
        setAuthSession,
        clearAuthSession,
        signOutUser,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider');
  return ctx;
}
