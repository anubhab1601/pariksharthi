'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import type { PublicAuthUser } from '@/lib/auth-backend';

const UNIVERSITY_NAME = 'C. V. Raman Global University';

export default function LoginPage() {
  const router = useRouter();
  const { setAuthSession } = useFirebase();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // First-run single Administrator setup (only shown when ADMIN_EMAIL/ADMIN_PASSWORD aren't set yet)
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [showAdminSetup, setShowAdminSetup] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { ok, data } = await safeFetchJson<{ configured?: boolean; envManaged?: boolean }>(
        '/api/auth/admin-setup'
      );
      if (active && ok && data) {
        setAdminConfigured(Boolean(data.configured));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const routeAuthenticatedUser = (user: PublicAuthUser, token: string) => {
    setAuthSession(user, token);
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const redirectParam = params?.get('redirect') || '';
    const isSafeRelative = redirectParam.startsWith('/') && !redirectParam.startsWith('//');

    if (user.role === 'admin') {
      router.push(isSafeRelative && redirectParam.startsWith('/admin') ? redirectParam : '/admin');
      return;
    }
    if (user.role === 'teacher') {
      router.push(
        isSafeRelative && redirectParam.startsWith('/teacher') ? redirectParam : '/teacher'
      );
      return;
    }
    router.push(
      isSafeRelative && (redirectParam.startsWith('/student') || redirectParam.startsWith('/exam'))
        ? redirectParam
        : '/student'
    );
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !password) {
      setErrorMsg('Please enter both your email address and password.');
      return;
    }

    setErrorMsg(null);
    setLoading(true);

    try {
      const { ok, data, error } = await safeFetchJson<{
        user?: PublicAuthUser;
        token?: string;
        error?: string;
      }>('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, password }),
      });

      if (!ok || !data?.user || !data?.token) {
        setErrorMsg(error || data?.error || 'Invalid email address or password.');
        return;
      }

      // Sign in to Firebase Auth in parallel if Email/Password provider is active
      try {
        await signInWithEmailAndPassword(auth, trimmed, password);
      } catch {
        // Server session remains authoritative if Firebase Email/Password isn't enabled yet
      }

      routeAuthenticatedUser(data.user, data.token);
    } catch {
      setErrorMsg('Unable to sign in right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setSetupError('Please enter a valid administrator email address.');
      return;
    }
    if (adminPassword.length < 8) {
      setSetupError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setSetupError('Passwords do not match.');
      return;
    }

    setSetupError(null);
    setSetupLoading(true);
    try {
      const { ok, data, error } = await safeFetchJson<{
        user?: PublicAuthUser;
        token?: string;
        error?: string;
      }>('/api/auth/admin-setup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: adminPassword,
          confirmPassword: adminConfirmPassword,
        }),
      });

      if (!ok || !data?.user || !data?.token) {
        setSetupError(error || data?.error || 'Unable to configure administrator account.');
        return;
      }

      setAdminConfigured(true);
      routeAuthenticatedUser(data.user, data.token);
    } catch {
      setSetupError('Unable to save administrator credentials right now.');
    } finally {
      setSetupLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <main className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col items-center text-center gap-2">
          <Link
            href="/"
            aria-label="PARIKSHARTHI Home"
            className="w-10 h-10 rounded bg-primary text-on-primary inline-flex items-center justify-center"
          >
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </Link>
          <h1 className="font-headline text-2xl font-semibold text-on-surface mt-1">
            Sign in to PARIKSHARTHI
          </h1>
          <p className="font-body text-xs text-on-surface-variant">
            {UNIVERSITY_NAME} · Examination Portal
          </p>
        </div>

        {!showAdminSetup ? (
          <>
            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleLogin} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  CGU Mail ID
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="university_mail@cgu-odisha.ac.in"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">Password</span>
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 text-on-surface-variant hover:text-on-surface"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <div className="flex items-center justify-end">
                <Link
                  href="/forgot-password"
                  className="font-label text-xs font-medium text-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
              >
                {loading ? 'Signing in...' : 'Login'}
              </button>
            </form>

            {!adminConfigured && (
              <div className="pt-3 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => {
                    setSetupError(null);
                    setShowAdminSetup(true);
                  }}
                  className="w-full py-2 px-3 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:border-primary inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  <span>First-Time Setup: Configure Administrator Account</span>
                </button>
              </div>
            )}

            <p className="text-center font-body text-xs text-on-surface-variant">
              New student at CGU?{' '}
              <Link
                href="/register"
                className="font-label text-xs font-medium text-primary hover:underline"
              >
                Register as a Student
              </Link>
            </p>
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="p-3 rounded bg-surface border border-outline-variant text-xs text-on-surface-variant">
              Set the single Administrator email (any domain allowed) and password. Once configured,
              only this Administrator can sign in to manage faculty accounts.
            </div>

            {setupError && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
              >
                {setupError}
              </div>
            )}

            <form onSubmit={handleClaimAdmin} className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Administrator Email (Any Domain)
                </span>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Administrator Password
                </span>
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Confirm Password
                </span>
                <input
                  type="password"
                  required
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <button
                type="submit"
                disabled={setupLoading}
                className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
              >
                {setupLoading ? 'Configuring...' : 'Save Admin Credentials & Sign In'}
              </button>

              <button
                type="button"
                onClick={() => setShowAdminSetup(false)}
                className="w-full py-2 rounded border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
              >
                Back to Login
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
