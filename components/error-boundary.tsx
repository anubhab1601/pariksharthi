'use client';

import React from 'react';
import Link from 'next/link';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
          <main className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 flex flex-col items-start gap-4">
            <span className="font-mono text-sm font-semibold text-error">500</span>
            <h1 className="font-headline text-2xl font-bold text-on-surface">
              Something went wrong
            </h1>
            <p className="font-body text-sm text-on-surface-variant leading-relaxed">
              Your saved workspace state is preserved. Retry the view or return to the home page.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
              >
                Retry Request
              </button>
              <Link
                href="/"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
              >
                Return Home
              </Link>
            </div>
          </main>
        </div>
      );
    }

    return this.props.children;
  }
}
