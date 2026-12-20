'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  QrCode,
  ShieldAlert,
  Radio,
  CalendarClock,
  CheckCircle2,
  Activity,
  BarChart3,
  ArrowRight,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { LiveIndicatorBadge, StatusBadge } from '@/components/status-badge';
import { LiveSessionStudent, PublicClassroomSession } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

export default function TeacherDashboardPage() {
  const { examinations, activityFeed, teacherProfile } =
    usePariksharthi();
  const { authToken } = useFirebase();

  const [sessions, setSessions] = useState<PublicClassroomSession[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [liveSessionStudents, setLiveSessionStudents] = useState<LiveSessionStudent[]>([]);

  useEffect(() => {
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const loadLiveBoard = async (fresh = false) => {
      const listRes = await safeFetchJson<{ sessions?: PublicClassroomSession[] }>(
        fresh ? '/api/sessions?fresh=1' : '/api/sessions',
        { cache: 'no-store', credentials: 'include', headers }
      );
      if (!active || !listRes.ok) return;
      const list = listRes.data?.sessions ?? [];
      setSessions(list);
      setSessionsLoaded(true);
      window.dispatchEvent(
        new CustomEvent('pariksharthi:sessions-synced', {
          detail: {
            activeCount: list.filter((s) => s.status !== 'Closed').length,
            sessions: list,
          },
        })
      );

      const ongoingSessions = list.filter((s) => s.status !== 'Closed');
      if (ongoingSessions.length === 0) {
        setLiveSessionStudents([]);
        return;
      }

      const detailResponses = await Promise.all(
        ongoingSessions.map((sess) =>
          safeFetchJson<{ liveStudents?: LiveSessionStudent[] }>(
            `/api/sessions/${sess.id}`,
            { cache: 'no-store', credentials: 'include', headers }
          )
        )
      );
      if (!active) return;

      const combined: LiveSessionStudent[] = [];
      for (const detRes of detailResponses) {
        if (detRes.ok && detRes.data?.liveStudents) {
          combined.push(...detRes.data.liveStudents);
        }
      }
      setLiveSessionStudents(combined);
    };

    void loadLiveBoard();
    const onSessionsChanged = () => {
      void loadLiveBoard(true);
    };
    window.addEventListener('pariksharthi:sessions-changed', onSessionsChanged);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadLiveBoard();
    }, 20000);
    return () => {
      active = false;
      window.removeEventListener('pariksharthi:sessions-changed', onSessionsChanged);
      window.clearInterval(timer);
    };
  }, [authToken]);

  const effectiveExaminations = useMemo(() => {
    if (!sessionsLoaded) return examinations;
    const latestByExamId = new Map<string, PublicClassroomSession>();
    for (const s of sessions) {
      const prev = latestByExamId.get(s.examId);
      if (!prev || s.createdAt > prev.createdAt) {
        latestByExamId.set(s.examId, s);
      }
    }
    return examinations.map((ex) => {
      const sess = latestByExamId.get(ex.id);
      if (!sess) {
        if (ex.status === 'Live') {
          return { ...ex, status: 'Completed' as const, activeSessionId: undefined };
        }
        return ex;
      }
      const nextStatus: typeof ex.status =
        sess.status === 'Closed' ? 'Completed' : 'Live';
      return {
        ...ex,
        status: nextStatus,
        resultsPublished: sess.resultsPublished,
      };
    });
  }, [examinations, sessions, sessionsLoaded]);

  const liveExams = useMemo(
    () => effectiveExaminations.filter((e) => e.status === 'Live'),
    [effectiveExaminations]
  );
  const scheduledExams = useMemo(
    () => effectiveExaminations.filter((e) => e.status === 'Scheduled'),
    [effectiveExaminations]
  );
  const primaryLiveExam = liveExams[0] ?? effectiveExaminations[0];

  const activeRoster = liveSessionStudents;
  const flaggedStudents = useMemo(
    () =>
      activeRoster.filter(
        (s) => s.status === 'Requires Attention' || s.violationsCount > 0
      ),
    [activeRoster]
  );
  const inProgressCount = useMemo(
    () =>
      activeRoster.filter(
        (s) => s.status === 'In Progress' || s.status === 'Requires Attention'
      ).length,
    [activeRoster]
  );

  const activeSessionsCount = sessions.filter((s) => s.status !== 'Closed').length;

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-label text-xs font-medium text-primary uppercase tracking-wider">
            Faculty Board · {teacherProfile.department}
          </p>
          <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface mt-1">
            Welcome back, {teacherProfile.shortName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {primaryLiveExam && (
            <Link
              href={`/teacher/examinations/${primaryLiveExam.id}/display`}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant text-on-surface font-label text-sm font-medium hover:border-primary hover:bg-surface-container-low transition-colors whitespace-nowrap"
            >
              <QrCode className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>Classroom QR</span>
            </Link>
          )}
          <Link
            href="/teacher/examinations/create"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create Exam</span>
          </Link>
        </div>
      </header>

      {flaggedStudents.length > 0 && (
        <section
          aria-label="Live Anti-Cheat Alert"
          className="bg-warning-container/70 border border-warning/40 rounded-md px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-md bg-warning/20 text-on-warning-container inline-flex items-center justify-center shrink-0 mt-0.5">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-title text-sm font-semibold text-on-warning-container">
                {flaggedStudents.length} student{flaggedStudents.length === 1 ? '' : 's'} flagged
                in ongoing examinations
              </p>
              <p className="font-body text-xs text-on-warning-container/90 mt-0.5">
                {flaggedStudents
                  .slice(0, 3)
                  .map(
                    (s) =>
                      `${resolveCandidateDisplay(s.name, s.rollNo).formatted} (${s.violationsCount} warning${s.violationsCount === 1 ? '' : 's'})`
                  )
                  .join(' · ')}
              </p>
            </div>
          </div>
          <Link
            href="/teacher/live-monitoring"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 shrink-0 self-start sm:self-center"
          >
            <span>View Live Monitor</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      )}

      <section aria-label="Faculty Quick Actions" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link
          href="/teacher/examinations/create"
          className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-md p-5 flex flex-col gap-3 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-md bg-primary-container text-primary inline-flex items-center justify-center">
              <Plus className="w-5 h-5" aria-hidden="true" />
            </span>
            <ArrowRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary transition-colors" />
          </div>
          <div>
            <h2 className="font-title text-base font-semibold text-on-surface">Create Exam</h2>
            <p className="font-body text-xs text-on-surface-variant mt-1">
              Build an exam, organise pasted MCQs, and configure rules.
            </p>
          </div>
        </Link>

        <Link
          href={
            primaryLiveExam
              ? `/teacher/examinations/${primaryLiveExam.id}/display`
              : '/teacher/examinations'
          }
          className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-md p-5 flex flex-col gap-3 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-md bg-secondary-container text-on-secondary-container inline-flex items-center justify-center">
              <QrCode className="w-5 h-5" aria-hidden="true" />
            </span>
            <ArrowRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary transition-colors" />
          </div>
          <div>
            <h2 className="font-title text-base font-semibold text-on-surface">
              Classroom QR Display
            </h2>
            <p className="font-body text-xs text-on-surface-variant mt-1">
              Project the 10-second rotating QR code for classroom entry.
            </p>
          </div>
        </Link>

        <Link
          href="/teacher/live-monitoring"
          className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-md p-5 flex flex-col gap-3 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-md bg-warning-container text-on-warning-container inline-flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            {flaggedStudents.length > 0 ? (
              <span className="px-2 py-0.5 rounded bg-error-container text-on-error-container font-label text-[11px] font-semibold tabular-nums">
                {flaggedStudents.length} Flagged
              </span>
            ) : (
              <ArrowRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary transition-colors" />
            )}
          </div>
          <div>
            <h2 className="font-title text-base font-semibold text-on-surface">
              Live Monitoring
            </h2>
            <p className="font-body text-xs text-on-surface-variant mt-1">
              Track ongoing examinations, student progress, and integrity status.
            </p>
          </div>
        </Link>
      </section>

      <section aria-label="Faculty Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-label text-xs text-on-surface-variant">Live Exams</p>
            <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-0.5">
              {sessionsLoaded ? activeSessionsCount : liveExams.length}
            </p>
          </div>
          <Radio className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-label text-xs text-on-surface-variant">Active Students</p>
            <p className="font-headline text-2xl font-bold text-primary tabular-nums mt-0.5">
              {inProgressCount}
            </p>
          </div>
          <Users className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-label text-xs text-on-surface-variant">Scheduled Exams</p>
            <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-0.5">
              {scheduledExams.length}
            </p>
          </div>
          <CalendarClock className="w-5 h-5 text-secondary shrink-0" aria-hidden="true" />
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-label text-xs text-on-surface-variant">Flagged Students</p>
            <p
              className={`font-headline text-2xl font-bold tabular-nums mt-0.5 ${
                flaggedStudents.length > 0 ? 'text-error' : 'text-success'
              }`}
            >
              {flaggedStudents.length}
            </p>
          </div>
          {flaggedStudents.length > 0 ? (
            <ShieldAlert className="w-5 h-5 text-error shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
          <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between gap-4">
            <h2 className="font-title text-base font-semibold text-on-surface">
              My Examinations
            </h2>
            <Link
              href="/teacher/examinations"
              className="font-label text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              View all ({effectiveExaminations.length})
            </Link>
          </div>

          <div className="divide-y divide-outline-variant">
            {effectiveExaminations.slice(0, 6).map((exam) => (
              <div
                key={exam.id}
                className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-surface-container-low/40 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/teacher/examinations/${exam.id}`}
                      className="font-body text-sm font-semibold text-on-surface hover:text-primary transition-colors truncate"
                    >
                      {exam.title}
                    </Link>
                    {exam.status === 'Live' && <LiveIndicatorBadge label="Live" />}
                    {exam.status === 'Scheduled' && (
                      <StatusBadge tone="secondary" label="Scheduled" />
                    )}
                    {exam.status === 'Draft' && <StatusBadge tone="neutral" label="Draft" />}
                    {exam.status === 'Completed' && (
                      <StatusBadge tone="primary" label="Completed" />
                    )}
                  </div>
                  <p className="font-body text-xs text-on-surface-variant mt-1">
                    {exam.subject} · {exam.courseClass} · {exam.durationMinutes} min ·{' '}
                    {exam.totalMarks} Marks
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href={`/teacher/examinations/${exam.id}/display`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR Display</span>
                  </Link>
                  <Link
                    href={`/teacher/examinations/${exam.id}/monitor`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-xs font-medium hover:border-primary hover:bg-surface-container-low"
                  >
                    <Activity className="w-3.5 h-3.5 text-primary" />
                    <span>Monitor</span>
                  </Link>
                  <Link
                    href={`/teacher/examinations/${exam.id}/results`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-xs font-medium hover:border-primary hover:bg-surface-container-low"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-success" />
                    <span>Results</span>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        <aside className="xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-base font-semibold text-on-surface">Recent Activity</h2>
            <Link
              href="/teacher/live-monitoring"
              className="font-label text-xs font-medium text-primary hover:underline"
            >
              Live Monitor
            </Link>
          </div>
          <ul className="flex flex-col divide-y divide-outline-variant">
            {activityFeed.slice(0, 6).map((item) => (
              <li key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    item.kind === 'success'
                      ? 'bg-success'
                      : item.kind === 'warning'
                      ? 'bg-warning'
                      : 'bg-primary'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="font-body text-sm text-on-surface leading-snug">
                    {item.message} <span className="font-medium">{item.highlight}</span>
                  </p>
                  <p className="font-body text-xs text-on-surface-variant mt-0.5">{item.meta}</p>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
}
