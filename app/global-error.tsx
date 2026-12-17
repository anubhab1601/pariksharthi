'use client';

import React from 'react';
import Link from 'next/link';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="bg-surface text-on-surface font-body antialiased min-h-screen flex items-center justify-center p-6">
        <main className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 flex flex-col items-start gap-4">
          <span className="font-mono text-base font-semibold text-error">500</span>
          <h1 className="font-headline text-2xl font-bold text-on-surface">
            Temporary Server Issue
          </h1>
          <p className="font-body text-sm text-on-surface-variant leading-relaxed">
            Your saved answers are safe. Please retry in a few moments or return to the home page.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              Retry Request
            </button>
            <Link
              href="/"
              className="px-4 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              Return Home
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
