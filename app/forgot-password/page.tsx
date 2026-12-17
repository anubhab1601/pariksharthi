'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { KeyRound, CheckCircle2 } from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '@/lib/firebase';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    setErrorMsg(null);
    setSending(true);
    try {
      await sendPasswordResetEmail(auth, trimmed);
      setSentTo(trimmed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('auth/user-not-found') || msg.includes('auth/operation-not-allowed')) {
        // Never leak account enumeration; show standard confirmation
        setSentTo(trimmed);
      } else {
        setErrorMsg(msg || 'Unable to send password reset email right now.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <main className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="w-10 h-10 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </span>
          <h1 className="font-headline text-2xl font-semibold text-on-surface mt-2">
            Reset your password
          </h1>
          <p className="font-body text-sm text-on-surface-variant">
            Enter your registered email address to receive a password reset link.
          </p>
        </div>

        {sentTo && (
          <div
            role="status"
            className="p-3.5 rounded bg-success-container text-on-success-container flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <p className="font-body text-xs">
              If an account exists for <span className="font-medium">{sentTo}</span>, a password
              reset link has been sent. You can also update your password anytime from your portal
              Settings once signed in.
            </p>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              Registered Email Address
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="university_mail@cgu-odisha.ac.in"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
          >
            {sending ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>

        <Link
          href="/login"
          className="text-center font-label text-xs font-medium text-primary hover:underline"
        >
          Back to Login
        </Link>
      </main>
    </div>
  );
}
