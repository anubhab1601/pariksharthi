'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { WifiOff, ClockAlert, Inbox, CheckCircle2 } from 'lucide-react';
import { PublicHeader, PublicFooter } from '@/components/public-header';

export default function SystemStatesPage() {
  const [retried, setRetried] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <PublicHeader />

      <main className="flex-1 p-6 lg:p-10">
        <div className="max-w-6xl mx-auto flex flex-col gap-8">
          <header>
            <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight">
              System, Error &amp; Empty States
            </h1>
            <p className="font-body text-sm text-on-surface-variant mt-1">
              Consistent, calm recovery states across PARIKSHARTHI.
            </p>
          </header>

          {retried && (
            <div
              role="status"
              className="p-3.5 rounded bg-success-container text-on-success-container text-xs font-medium flex items-center justify-between gap-4"
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Request retried successfully. All saved responses remain intact.
              </span>
              <button
                type="button"
                onClick={() => setRetried(false)}
                className="underline font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <span className="font-mono text-sm font-medium text-primary">404</span>
              <h2 className="font-title text-base font-semibold text-on-surface">Page Not Found</h2>
              <p className="font-body text-xs text-on-surface-variant">
                The examination or page you requested could not be found.
              </p>
              <Link
                href="/"
                className="mt-2 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
              >
                Return Home
              </Link>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <span className="font-mono text-sm font-medium text-warning">403</span>
              <h2 className="font-title text-base font-semibold text-on-surface">
                Access Restricted
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Your role does not have permission to view this portal section.
              </p>
              <Link
                href="/student"
                className="mt-2 px-4 py-2 rounded border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
              >
                Go to Dashboard
              </Link>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <span className="font-mono text-sm font-medium text-error">500</span>
              <h2 className="font-title text-base font-semibold text-on-surface">
                Temporary Server Issue
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Your saved answers are safe. Please retry in a few moments.
              </p>
              <button
                type="button"
                onClick={() => setRetried(true)}
                className="mt-2 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
              >
                Retry Request
              </button>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <WifiOff className="w-6 h-6 text-warning" aria-hidden="true" />
              <h2 className="font-title text-base font-semibold text-on-surface">
                Connection Lost
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Reconnecting automatically. Recent answers are queued locally.
              </p>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <ClockAlert className="w-6 h-6 text-primary" aria-hidden="true" />
              <h2 className="font-title text-base font-semibold text-on-surface">
                Session Expired
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Please sign in again to continue managing your examinations.
              </p>
              <Link
                href="/login"
                className="mt-2 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
              >
                Sign In
              </Link>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col items-start gap-3">
              <Inbox className="w-6 h-6 text-on-surface-variant" aria-hidden="true" />
              <h2 className="font-title text-base font-semibold text-on-surface">
                No Examinations Yet
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                No scheduled or completed examinations match your current view.
              </p>
            </article>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
