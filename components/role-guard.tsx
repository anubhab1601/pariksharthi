'use client';

import React from 'react';
import Link from 'next/link';
import { Lock, Loader2, ArrowRight, LogOut } from 'lucide-react';
import { useFirebase } from '@/components/firebase-provider';
import type { AuthRole } from '@/lib/auth-backend';

const ROLE_LABELS: Record<AuthRole, { title: string; dashboardPath: string; dashboardLabel: string }> = {
  teacher: {
    title: 'Faculty',
    dashboardPath: '/teacher',
    dashboardLabel: 'Go to Faculty Dashboard',
  },
  student: {
    title: 'Student',
    dashboardPath: '/student',
    dashboardLabel: 'Go to Student Dashboard',
  },
  admin: {
    title: 'Administrator',
    dashboardPath: '/admin',
    dashboardLabel: 'Go to Admin Dashboard',
  },
};

export function RolePortalGuard({
  requiredRole,
  portalName,
  children,
}: {
  requiredRole: AuthRole;
  portalName: string;
  children: React.ReactNode;
}) {
  const { authReady, authUser, signOutUser } = useFirebase();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-primary" aria-hidden="true" />
          <p className="font-body text-sm text-on-surface-variant">
            Verifying {ROLE_LABELS[requiredRole].title.toLowerCase()} session...
          </p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    const loginHref =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/student/join')
        ? `/login?redirect=${encodeURIComponent(
            `${window.location.pathname}${window.location.search}`
          )}`
        : '/login';
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 text-center flex flex-col items-center gap-4">
          <span className="w-11 h-11 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-headline text-xl font-semibold text-on-surface">
              {ROLE_LABELS[requiredRole].title} Sign-In Required
            </h1>
            <p className="font-body text-sm text-on-surface-variant mt-1">
              Sign in with your {ROLE_LABELS[requiredRole].title.toLowerCase()} credentials to access
              the {portalName}.
            </p>
          </div>
          <Link
            href={loginHref}
            className="w-full py-2.5 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
          >
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  if (authUser.role !== requiredRole) {
    const currentMeta = ROLE_LABELS[authUser.role];
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 text-center flex flex-col items-center gap-4">
          <span className="w-11 h-11 rounded bg-error-container text-on-error-container inline-flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-headline text-xl font-semibold text-on-surface">
              {ROLE_LABELS[requiredRole].title} Access Only
            </h1>
            <p className="font-body text-sm text-on-surface-variant mt-1">
              The {portalName} is restricted to {ROLE_LABELS[requiredRole].title.toLowerCase()}{' '}
              accounts. You are signed in as {authUser.name} ({currentMeta.title}).
            </p>
          </div>
          <div className="w-full flex flex-col gap-2.5">
            <Link
              href={currentMeta.dashboardPath}
              className="w-full py-2.5 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 inline-flex items-center justify-center gap-2"
            >
              <span>{currentMeta.dashboardLabel}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/login"
              onClick={() => void signOutUser()}
              className="w-full py-2.5 px-4 rounded border border-outline-variant bg-surface text-on-surface font-label text-sm font-medium hover:bg-surface-container-low inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign Out &amp; Switch Account</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
