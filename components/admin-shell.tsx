'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ShieldCheck,
  LayoutDashboard,
  UserCog,
  SlidersHorizontal,
  Menu,
  X,
  LogOut,
  Lock,
} from 'lucide-react';
import { useFirebase } from '@/components/firebase-provider';

interface AdminNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { authUser, signOutUser } = useFirebase();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAdminSession = authUser?.role === 'admin';

  if (!isAdminSession) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 text-center flex flex-col items-center gap-4">
          <span className="w-11 h-11 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-headline text-xl font-semibold text-on-surface">
              Administrator Access Required
            </h1>
            <p className="font-body text-sm text-on-surface-variant mt-1">
              Sign in with the designated Administrator credentials to access the Admin Portal and
              manage faculty accounts.
            </p>
          </div>
          <Link
            href="/login"
            className="w-full py-2.5 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
          >
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  const navItems: AdminNavItem[] = [
    { label: 'Overview', href: '/admin', icon: LayoutDashboard },
    { label: 'Faculty & Students', href: '/admin/users', icon: UserCog },
    { label: 'Platform Settings', href: '/admin/settings', icon: SlidersHorizontal },
  ];

  const isNavActive = (href: string) => {
    if (href === '/admin') return pathname === '/admin';
    return pathname.startsWith(href);
  };

  const adminInitials = (authUser.name || 'SA')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebar = () => (
    <div className="flex flex-col justify-between h-full gap-6">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between px-2 pt-2">
          <Link
            href="/"
            className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <span className="w-9 h-9 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline text-base font-bold text-on-surface leading-tight tracking-tight">
                PARIKSHARTHI
              </p>
              <p className="font-label text-xs text-on-surface-variant">Admin Portal</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden w-9 h-9 rounded border border-outline-variant inline-flex items-center justify-center text-on-surface"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Admin Navigation" className="flex flex-col gap-1">
          {navItems.map((item) => {
            const active = isNavActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded font-label text-sm font-medium transition-colors duration-100 whitespace-nowrap ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-3">
        <Link
          href="/login"
          onClick={() => void signOutUser()}
          className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:border-primary hover:bg-surface-container-low transition-colors"
        >
          <span>Logout</span>
          <LogOut className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
        </Link>

        <div className="border-t border-outline-variant pt-4 px-2 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-primary-container text-on-primary-container font-title text-sm font-semibold flex items-center justify-center shrink-0">
            {adminInitials}
          </div>
          <div className="min-w-0">
            <p className="font-title text-sm font-semibold text-on-surface truncate">
              {authUser.name}
            </p>
            <p className="font-body text-xs text-on-surface-variant truncate">{authUser.email}</p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      {/* Mobile Top Bar */}
      <header className="lg:hidden bg-surface-container-lowest border-b border-outline-variant px-4 h-16 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="w-10 h-10 rounded border border-outline-variant inline-flex items-center justify-center text-on-surface"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link href="/" className="font-headline text-base font-bold text-on-surface">
            PARIKSHARTHI
          </Link>
        </div>
        <span className="font-label text-xs text-on-surface-variant">Admin</span>
      </header>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-on-surface/30"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-surface-container-lowest border-r border-outline-variant h-full p-4 overflow-y-auto">
            {renderSidebar()}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-surface-container-lowest border-r border-outline-variant min-h-screen sticky top-0 h-screen p-4 overflow-y-auto">
        {renderSidebar()}
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">{children}</div>
    </div>
  );
}
