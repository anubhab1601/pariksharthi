'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ClipboardList,
  PlusSquare,
  Activity,
  BarChart3,
  Users,
  Settings,
  GraduationCap,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { RolePortalGuard } from '@/components/role-guard';
import { PublicClassroomSession } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';

interface NavItem {
  label: string;
  href: string;
  matchPrefixes: string[];
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

export function TeacherShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { teacherProfile, examinations, updateExamination, deleteExamination } = usePariksharthi();
  const { signOutUser, authUser, authToken, authReady } = useFirebase();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [serverActiveLiveCount, setServerActiveLiveCount] = useState<number | null>(null);
  const examinationsRef = useRef(examinations);
  const isTeacher = authUser?.role === 'teacher';

  useEffect(() => {
    examinationsRef.current = examinations;
  }, [examinations]);

  const syncActiveSessions = useCallback(
    async (options?: { fresh?: boolean; deletedExamId?: string }) => {
      if (!authReady || !isTeacher) return;
      if (options?.deletedExamId) {
        setServerActiveLiveCount((prev) =>
          prev !== null ? Math.max(0, prev - 1) : prev
        );
      }
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const url = options?.fresh ? '/api/sessions?fresh=1' : '/api/sessions';
      const res = await safeFetchJson<{
        sessions?: PublicClassroomSession[];
        deletedExamIds?: string[];
      }>(url, {
        cache: 'no-store',
        headers,
      });
      if (!res.ok || !res.data?.sessions) return;

      const deletedSet = new Set(res.data.deletedExamIds ?? []);
      if (options?.deletedExamId) {
        deletedSet.add(options.deletedExamId);
      }
      for (const id of deletedSet) {
        deleteExamination(id);
      }

      const sessions = res.data.sessions.filter((s) => !deletedSet.has(s.examId));
      const activeSessions = sessions.filter((s) => s.status !== 'Closed');
      setServerActiveLiveCount(activeSessions.length);

      // Reconcile any local examination still marked Live whose server session has closed or been deleted
      const activeExamIds = new Set(activeSessions.map((s) => s.examId));
      const closedByExamId = new Map<string, PublicClassroomSession>();
      for (const s of sessions) {
        if (s.status === 'Closed' && !activeExamIds.has(s.examId)) {
          closedByExamId.set(s.examId, s);
        }
      }
      for (const exam of examinationsRef.current) {
        if (deletedSet.has(exam.id)) continue;
        if (exam.status === 'Live' && !activeExamIds.has(exam.id)) {
          const closedSession = closedByExamId.get(exam.id);
          if (closedSession) {
            updateExamination(exam.id, {
              status: 'Completed',
              resultsPublished: closedSession.resultsPublished,
            });
          } else {
            updateExamination(exam.id, {
              status: 'Completed',
              activeSessionId: undefined,
            });
          }
        }
      }
    },
    [authReady, isTeacher, authToken, updateExamination, deleteExamination]
  );

  useEffect(() => {
    if (!authReady || !isTeacher) return;
    const isRealtimeRoute =
      pathname?.includes('/display') ||
      pathname?.includes('/monitor') ||
      pathname?.includes('/live-monitoring');
    const initial = window.setTimeout(() => {
      void syncActiveSessions();
    }, 0);
    const onSessionsChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ fresh?: boolean; deletedExamId?: string }>).detail;
      void syncActiveSessions({ fresh: true, deletedExamId: detail?.deletedExamId });
    };
    const onSessionsSynced = (ev: Event) => {
      const detail = (ev as CustomEvent<{ activeCount?: number; sessions?: PublicClassroomSession[] }>).detail;
      if (typeof detail?.activeCount === 'number') {
        setServerActiveLiveCount(Math.max(0, detail.activeCount));
      } else if (Array.isArray(detail?.sessions)) {
        setServerActiveLiveCount(detail.sessions.filter((s) => s.status !== 'Closed').length);
      }
    };
    window.addEventListener('pariksharthi:sessions-changed', onSessionsChanged);
    window.addEventListener('pariksharthi:sessions-synced', onSessionsSynced);
    if (isRealtimeRoute) {
      return () => {
        window.clearTimeout(initial);
        window.removeEventListener('pariksharthi:sessions-changed', onSessionsChanged);
        window.removeEventListener('pariksharthi:sessions-synced', onSessionsSynced);
      };
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void syncActiveSessions();
    }, 60000);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener('pariksharthi:sessions-changed', onSessionsChanged);
      window.removeEventListener('pariksharthi:sessions-synced', onSessionsSynced);
      window.clearInterval(timer);
    };
  }, [authReady, isTeacher, pathname, syncActiveSessions]);

  const liveCount = serverActiveLiveCount ?? 0;

  const navItems: NavItem[] = [
    {
      label: 'Overview',
      href: '/teacher',
      matchPrefixes: ['/teacher'],
      icon: LayoutDashboard,
    },
    {
      label: 'My Examinations',
      href: '/teacher/examinations',
      matchPrefixes: ['/teacher/examinations'],
      icon: ClipboardList,
    },
    {
      label: 'Create Exam',
      href: '/teacher/examinations/create',
      matchPrefixes: ['/teacher/examinations/create', '/teacher/ai-assistant'],
      icon: PlusSquare,
    },
    {
      label: 'Live Monitoring',
      href: '/teacher/live-monitoring',
      matchPrefixes: ['/teacher/live-monitoring'],
      icon: Activity,
      badge: liveCount > 0 ? String(liveCount) : undefined,
    },
    {
      label: 'Results & Reports',
      href: '/teacher/results',
      matchPrefixes: ['/teacher/results'],
      icon: BarChart3,
    },
    {
      label: 'Students',
      href: '/teacher/students',
      matchPrefixes: ['/teacher/students'],
      icon: Users,
    },
    {
      label: 'Settings',
      href: '/teacher/settings',
      matchPrefixes: ['/teacher/settings'],
      icon: Settings,
    },
  ];

  const isNavActive = (item: NavItem) => {
    if (item.href === '/teacher') {
      return pathname === '/teacher';
    }
    if (item.href === '/teacher/examinations') {
      return (
        pathname === '/teacher/examinations' ||
        (pathname.startsWith('/teacher/examinations/') &&
          !pathname.startsWith('/teacher/examinations/create'))
      );
    }
    return item.matchPrefixes.some((p) => pathname.startsWith(p));
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col justify-between h-full gap-6">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between px-2 pt-1">
          <Link
            href="/"
            className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <span className="w-9 h-9 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline text-base font-bold text-on-surface leading-tight tracking-tight">
                PARIKSHARTHI
              </p>
              <p className="font-label text-xs text-on-surface-variant">Teacher Portal</p>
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

        <nav aria-label="Teacher Navigation" className="flex flex-col gap-1">
          {navItems.map((item) => {
            const active = isNavActive(item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between gap-2 px-2.5 py-2.5 rounded font-label text-sm font-medium transition-colors duration-100 whitespace-nowrap ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </span>
                {item.badge && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-success-container text-on-success-container font-mono text-[10px] font-semibold tabular-nums whitespace-nowrap">
                    {item.badge} live
                  </span>
                )}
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
          <div className="w-9 h-9 rounded-full bg-secondary-container text-on-secondary-container font-title text-sm font-semibold flex items-center justify-center shrink-0">
            {teacherProfile.initials}
          </div>
          <div className="min-w-0">
            <p className="font-title text-sm font-semibold text-on-surface truncate">
              {teacherProfile.shortName}
            </p>
            <p className="font-body text-xs text-on-surface-variant truncate">
              {teacherProfile.department}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <RolePortalGuard requiredRole="teacher" portalName="Faculty Portal">
      <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
        {/* Mobile Top Bar */}
        <header className="lg:hidden bg-surface-container-lowest border-b border-outline-variant px-4 h-14 flex items-center justify-between sticky top-0 z-30">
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
          <span className="font-label text-xs text-on-surface-variant truncate max-w-[140px]">
            {teacherProfile.shortName}
          </span>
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
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-[272px] shrink-0 bg-surface-container-lowest border-r border-outline-variant min-h-screen sticky top-0 h-screen p-4 overflow-y-auto">
          {renderSidebarContent()}
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col">{children}</div>
      </div>
    </RolePortalGuard>
  );
}
