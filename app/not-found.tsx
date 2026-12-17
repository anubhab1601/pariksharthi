import React from 'react';
import Link from 'next/link';
import { GraduationCap } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-headline text-lg font-bold text-on-surface tracking-tight">
              PARIKSHARTHI
            </span>
          </Link>
          <Link
            href="/login"
            className="font-label text-sm font-medium text-primary hover:underline"
          >
            Sign In
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <article className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 flex flex-col items-start gap-4">
          <span className="font-mono text-base font-semibold text-primary">404</span>
          <h1 className="font-headline text-2xl font-bold text-on-surface">Page Not Found</h1>
          <p className="font-body text-sm text-on-surface-variant leading-relaxed">
            The examination or page you requested could not be found. Check the link or return to
            your portal.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/"
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              Return Home
            </Link>
            <Link
              href="/student"
              className="px-4 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              Student Portal
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
