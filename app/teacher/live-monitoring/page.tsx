'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Clock,
  CopyX,
  EyeOff,
  Maximize2,
  OctagonX,
  Play,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { LiveIndicatorBadge, StatusBadge } from '@/components/status-badge';
import {
  AntiCheatViolationType,
  LiveSessionStudent,
  PublicClassroomSession,
} from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { formatSecondsCompact } from '@/lib/timing';
import { computeClockOffsetMs, computeSynchronizedSecondsLeft } from '@/lib/countdown-sync';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

type FilterTab = 'all' | 'waiting' | 'flagged' | 'in_progress' | 'submitted' | 'disconnected';

function ViolationBadge({ type, title }: { type?: AntiCheatViolationType; title: string }) {
  if (type === 'fullscreen_exit') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-error-container text-on-error-container font-label text-[11px] font-medium">
        <Maximize2 className="w-3 h-3" />
        Fullscreen Exit
      </span>
    );
  }
  if (type === 'overlay_blur') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-error-container text-on-error-container font-label text-[11px] font-medium">
        <EyeOff className="w-3 h-3" />
        Overlay / Circle to Search
      </span>
    );
  }
  if (type === 'split_screen') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-[11px] font-medium">
        <AlertTriangle className="w-3 h-3" />
        Split-Screen
      </span>
    );
  }
  if (type === 'copy_attempt') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label text-[11px] font-medium">
        <CopyX className="w-3 h-3" />
        Copy Blocked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-[11px] font-medium">
      <ShieldAlert className="w-3 h-3" />
      {title}
    </span>
  );
}

export default function LiveMonitoringPage() {
  const { updateExamination } = usePariksharthi();
  const { authToken } = useFirebase();

  const [sessions, setSessions] = useState<PublicClassroomSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [sessionStudents, setSessionStudents] = useState<LiveSessionStudent[]>([]);
  const [activityLogs, setActivityLogs] = useState<
    Array<{ id: string; timestamp: number; message: string }>
  >([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmStopExam, setConfirmStopExam] = useState(false);
  const [stoppingExam, setStoppingExam] = useState(false);
  const [startingTest, setStartingTest] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [lastEndedExamId, setLastEndedExamId] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const listFetchAtRef = useRef<number>(0);
  const didInitialFreshFetchRef = useRef<boolean>(false);
  const recentlyClosedExamIdsRef = useRef<Set<string>>(new Set());

  const syncServerClockFromSessions = useCallback((list: PublicClassroomSession[]) => {
    const withServerTime = list.find((s) => typeof s.serverNow === 'number');
    const now = Date.now();
    if (withServerTime?.serverNow) {
      setClockOffsetMs(computeClockOffsetMs(withServerTime.serverNow, now));
    }
    setClockNow(now);
  }, []);

  const broadcastSessionsSynced = useCallback((list: PublicClassroomSession[]) => {
    if (typeof window === 'undefined') return;
    const activeCount = list.filter((s) => s.status !== 'Closed').length;
    window.dispatchEvent(
      new CustomEvent('pariksharthi:sessions-synced', {
        detail: { activeCount, sessions: list },
      })
    );
  }, []);

  const fetchSessionsAndRoster = useCallback(
    async (forceList = false) => {
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const nowMs = Date.now();
      const shouldFetchList =
        forceList || !selectedSessionId || nowMs - listFetchAtRef.current >= 24_000;

      if (shouldFetchList) {
        const listRes = await safeFetchJson<{
          sessions?: PublicClassroomSession[];
          deletedExamIds?: string[];
        }>(forceList ? '/api/sessions?fresh=1' : '/api/sessions', {
          cache: 'no-store',
          credentials: 'include',
          headers,
        });
        if (listRes.ok && listRes.data?.sessions) {
          listFetchAtRef.current = Date.now();
          const deletedSet = new Set(listRes.data.deletedExamIds ?? []);
          const rawSessions = listRes.data.sessions.filter((s) => !deletedSet.has(s.examId));
          // Reconcile recently closed exams: once server confirms zero active sessions remain for an exam, drop it from the client guard.
          for (const closedExamId of Array.from(recentlyClosedExamIdsRef.current)) {
            const hasServerActive = rawSessions.some(
              (s) => s.examId === closedExamId && s.status !== 'Closed'
            );
            if (!hasServerActive) {
              recentlyClosedExamIdsRef.current.delete(closedExamId);
            }
          }
          const nextSessions = rawSessions.map((s) =>
            recentlyClosedExamIdsRef.current.has(s.examId) && s.status !== 'Closed'
              ? { ...s, status: 'Closed' as const }
              : s
          );
          syncServerClockFromSessions(nextSessions);
          setSessions(nextSessions);
          broadcastSessionsSynced(nextSessions);
          if (selectedSessionId) {
            const selected = nextSessions.find((s) => s.id === selectedSessionId);
            if (!selected || selected.status === 'Closed') {
              listFetchAtRef.current = 0;
              setSelectedSessionId(null);
              setSessionStudents([]);
              setActivityLogs([]);
              window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
            }
          }
        }
        setLoading(false);
      }

      if (selectedSessionId) {
        const detRes = await safeFetchJson<{
          session?: PublicClassroomSession;
          liveStudents?: LiveSessionStudent[];
          activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
        }>(`/api/sessions/${selectedSessionId}`, {
          cache: 'no-store',
          credentials: 'include',
          headers,
        });
        if (detRes.ok && detRes.data) {
          if (detRes.data.session?.serverNow) {
            setClockOffsetMs(computeClockOffsetMs(detRes.data.session.serverNow, Date.now()));
            setClockNow(Date.now());
          }
          if (detRes.data.session?.status === 'Closed') {
            const closedSess = detRes.data.session;
            recentlyClosedExamIdsRef.current.add(closedSess.examId);
            listFetchAtRef.current = 0;
            setSessions((prev) => {
              const updated = prev.map((s) =>
                s.id === closedSess.id || s.examId === closedSess.examId
                  ? { ...s, status: 'Closed' as const, resultsPublished: closedSess.resultsPublished }
                  : s
              );
              broadcastSessionsSynced(updated);
              return updated;
            });
            setSelectedSessionId(null);
            setSessionStudents([]);
            setActivityLogs([]);
            setLastEndedExamId(closedSess.examId);
            setStatusBanner(
              `"${closedSess.examTitle}" has ended and moved to Results & Reports.`
            );
            updateExamination(closedSess.examId, {
              status: 'Completed',
              resultsPublished: closedSess.resultsPublished,
            });
            window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
          } else {
            if (detRes.data.session) {
              const latestSess = detRes.data.session;
              setSessions((prev) => {
                const updated = prev.map((s) => (s.id === latestSess.id ? latestSess : s));
                broadcastSessionsSynced(updated);
                return updated;
              });
            }
            setSessionStudents(detRes.data.liveStudents ?? []);
            setActivityLogs(detRes.data.activityLogs ?? []);
          }
        }
        setLoading(false);
      }
    },
    [selectedSessionId, authToken, updateExamination, syncServerClockFromSessions, broadcastSessionsSynced]
  );

  const selectedSessionStatus = useMemo(
    () =>
      selectedSessionId
        ? sessions.find((s) => s.id === selectedSessionId)?.status ?? null
        : null,
    [selectedSessionId, sessions]
  );

  const hasAnyWaitingSession = useMemo(
    () => sessions.some((s) => s.status === 'Waiting for Students'),
    [sessions]
  );

  useEffect(() => {
    const initial = window.setTimeout(() => {
      const needsFresh = !didInitialFreshFetchRef.current;
      didInitialFreshFetchRef.current = true;
      void fetchSessionsAndRoster(needsFresh);
    }, 0);
    const onSessionsChanged = () => {
      listFetchAtRef.current = 0;
      void fetchSessionsAndRoster(true);
    };
    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        void fetchSessionsAndRoster();
      }
    };
    window.addEventListener('pariksharthi:sessions-changed', onSessionsChanged);
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    const pollIntervalMs =
      selectedSessionStatus === 'Waiting for Students' || hasAnyWaitingSession ? 3000 : 8000;
    const interval = window.setInterval(() => {
      void fetchSessionsAndRoster();
    }, pollIntervalMs);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener('pariksharthi:sessions-changed', onSessionsChanged);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.clearInterval(interval);
    };
  }, [fetchSessionsAndRoster, selectedSessionStatus, hasAnyWaitingSession]);

  const ongoingSessions = useMemo(() => {
    return [...sessions]
      .filter((s) => s.status !== 'Closed')
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [sessions]);

  const hasAnyLiveSession = useMemo(
    () => ongoingSessions.some((s) => s.status === 'Live' && Boolean(s.durationEndAt)),
    [ongoingSessions]
  );

  useEffect(() => {
    if (!hasAnyLiveSession) return;
    const tick = window.setInterval(() => {
      setClockNow(Date.now());
    }, 250);
    return () => window.clearInterval(tick);
  }, [hasAnyLiveSession]);

  const activeSession = useMemo(
    () =>
      selectedSessionId
        ? ongoingSessions.find((s) => s.id === selectedSessionId) ?? null
        : null,
    [ongoingSessions, selectedSessionId]
  );

  const activeSessionSecondsLeft = activeSession
    ? computeSynchronizedSecondsLeft({
        durationEndAt: activeSession.durationEndAt,
        clockOffsetMs,
        fallbackDurationMinutes: activeSession.durationMinutes,
        status: activeSession.status,
        clientNow: clockNow,
      })
    : null;

  const hasActiveSession = Boolean(activeSession);
  const roster = useMemo(() => {
    if (!hasActiveSession) return [];
    return sessionStudents;
  }, [hasActiveSession, sessionStudents]);

  const counts = useMemo(() => {
    const waiting = roster.filter((s) => s.status === 'Waiting').length;
    const flagged = roster.filter(
      (s) => s.status === 'Requires Attention' || s.violationsCount > 0
    ).length;
    const inProgress = roster.filter(
      (s) => s.status === 'In Progress' || s.status === 'Requires Attention'
    ).length;
    const submitted = roster.filter((s) => s.status === 'Submitted').length;
    const disconnected = roster.filter((s) => s.status === 'Disconnected').length;
    return { total: roster.length, waiting, flagged, inProgress, submitted, disconnected };
  }, [roster]);

  const filteredStudents = useMemo(() => {
    return roster.filter((s) => {
      if (filterTab === 'waiting' && s.status !== 'Waiting') {
        return false;
      }
      if (
        filterTab === 'flagged' &&
        s.status !== 'Requires Attention' &&
        s.violationsCount === 0
      ) {
        return false;
      }
      if (
        filterTab === 'in_progress' &&
        s.status !== 'In Progress' &&
        s.status !== 'Requires Attention'
      ) {
        return false;
      }
      if (filterTab === 'submitted' && s.status !== 'Submitted') {
        return false;
      }
      if (filterTab === 'disconnected' && s.status !== 'Disconnected') {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const cand = resolveCandidateDisplay(s.name, s.rollNo);
        return (
          cand.displayName.toLowerCase().includes(q) ||
          (cand.regNo || s.rollNo).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [roster, filterTab, searchQuery]);

  const selectedStudent =
    roster.find((s) => s.studentId === selectedStudentId) ??
    filteredStudents[0] ??
    roster[0] ??
    null;

  const handleOpenSessionCard = (sessionId: string) => {
    setSelectedSessionId(sessionId);
    setSessionStudents([]);
    setActivityLogs([]);
    setSelectedStudentId('');
    setFilterTab('all');
    setSearchQuery('');
    setConfirmStopExam(false);
    setStatusBanner(null);
  };

  const handleStartTest = async () => {
    if (!activeSession || startingTest) return;
    setStartingTest(true);
    const res = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
      `/api/sessions/${activeSession.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ status: 'Live' }),
      }
    );
    if (res.ok && res.data?.session) {
      const updated = res.data.session;
      const now = Date.now();
      if (typeof updated.serverNow === 'number') {
        setClockOffsetMs(computeClockOffsetMs(updated.serverNow, now));
      }
      recentlyClosedExamIdsRef.current.delete(activeSession.examId);
      setClockNow(now);
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      updateExamination(activeSession.examId, { status: 'Live' });
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      setStatusBanner(
        `"${activeSession.examTitle}" started live. Synchronized countdown is active for everyone.`
      );
    } else if (res.error) {
      setStatusBanner(res.error);
    }
    setStartingTest(false);
  };

  const handleStopExamEarly = async () => {
    if (!activeSession || stoppingExam) return;
    setStoppingExam(true);
    const res = await safeFetchJson<{
      session?: PublicClassroomSession;
      liveStudents?: LiveSessionStudent[];
      activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
      error?: string;
    }>(`/api/sessions/${activeSession.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ stopEarly: true, status: 'Closed' }),
    });

    if (res.ok && res.data?.session) {
      const updated = res.data.session;
      const endedExamId = activeSession.examId;
      const endedExamTitle = activeSession.examTitle;
      recentlyClosedExamIdsRef.current.add(endedExamId);
      listFetchAtRef.current = 0;
      setSessions((prev) => {
        const nextList = prev.filter(
          (s) => s.id !== updated.id && s.examId !== endedExamId
        );
        broadcastSessionsSynced(nextList);
        return nextList;
      });
      updateExamination(endedExamId, {
        status: 'Completed',
        resultsPublished: updated.resultsPublished,
      });
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      setSelectedSessionId(null);
      setSessionStudents([]);
      setActivityLogs([]);
      setLastEndedExamId(endedExamId);
      setStatusBanner(
        updated.resultsPublished
          ? `"${endedExamTitle}" was stopped and moved to Results & Reports (results auto-released).`
          : `"${endedExamTitle}" was stopped and moved to Results & Reports. All active attempts were submitted.`
      );
    } else {
      setStatusBanner(res.error || 'Unable to stop the examination right now.');
    }
    setConfirmStopExam(false);
    setStoppingExam(false);
  };

  // Stage 1: Clickable Ongoing Examination Cards
  if (!selectedSessionId || !activeSession) {
    return (
      <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-3xl font-bold text-on-surface">Live Monitoring</h1>
            <p className="font-body text-sm text-on-surface-variant mt-1">
              Select an ongoing examination to inspect student status and integrity logs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchSessionsAndRoster(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-xs font-medium text-on-surface hover:border-primary self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </header>

        {statusBanner && (
          <div
            role="status"
            className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex flex-wrap items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusBanner}</span>
            </span>
            {lastEndedExamId && (
              <Link
                href={`/teacher/results?examId=${encodeURIComponent(lastEndedExamId)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 whitespace-nowrap"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>View Results &amp; Reports</span>
              </Link>
            )}
          </div>
        )}

        {loading && ongoingSessions.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-10 text-center text-sm text-on-surface-variant">
            Loading ongoing examinations...
          </div>
        ) : ongoingSessions.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
            <Users className="w-8 h-8 text-on-surface-variant" />
            <p className="font-title text-base font-semibold text-on-surface">
              No active examinations right now
            </p>
            <Link
              href="/teacher/examinations/create"
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
            >
              Create Exam
            </Link>
          </div>
        ) : (
          <section
            aria-label="Ongoing Examinations"
            className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
          >
            {ongoingSessions.map((sess) => {
              const joined = sess.joinedCount;
              const inProgress = sess.inProgressCount;
              const flagged = sess.flaggedCount;
              const submitted = sess.submittedCount;
              const disconnected = sess.disconnectedCount;

              const waiting = sess.waitingCount ?? 0;

              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => handleOpenSessionCard(sess.id)}
                  className="text-left bg-surface-container-lowest border border-outline-variant rounded-md p-5 hover:border-primary hover:shadow-sm transition-all flex flex-col gap-4 group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <LiveIndicatorBadge label={sess.status} />
                    <ChevronRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary shrink-0" />
                  </div>

                  <div>
                    <h2 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                      {sess.examTitle}
                    </h2>
                    <p className="font-body text-xs text-on-surface-variant mt-1">
                      {sess.subject} · {sess.courseClass} · {sess.durationMinutes} mins
                    </p>
                  </div>

                  <div className="grid grid-cols-5 gap-2 pt-3 border-t border-outline-variant">
                    <div>
                      <p className="font-label text-[11px] text-on-surface-variant">Waiting</p>
                      <p className="font-headline text-lg font-bold text-warning tabular-nums">
                        {waiting}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[11px] text-on-surface-variant">In Progress</p>
                      <p className="font-headline text-lg font-bold text-primary tabular-nums">
                        {inProgress}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[11px] text-on-surface-variant">Flagged</p>
                      <p
                        className={`font-headline text-lg font-bold tabular-nums ${
                          flagged > 0 ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {flagged}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[11px] text-on-surface-variant">Submitted</p>
                      <p className="font-headline text-lg font-bold text-success tabular-nums">
                        {submitted}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[11px] text-on-surface-variant">Offline</p>
                      <p
                        className={`font-headline text-lg font-bold tabular-nums ${
                          disconnected > 0 ? 'text-error' : 'text-on-surface-variant'
                        }`}
                      >
                        {disconnected}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-on-surface-variant">
                    <span className="tabular-nums">{joined} joined</span>
                    <span className="font-label font-medium text-primary">View Students</span>
                  </div>
                </button>
              );
            })}
          </section>
        )}
      </main>
    );
  }

  // Stage 2: Selected Examination Student Status View (Read-only Monitoring)
  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <div>
        <button
          type="button"
          onClick={() => {
            listFetchAtRef.current = 0;
            setSelectedSessionId(null);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Ongoing Examinations</span>
        </button>

        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <LiveIndicatorBadge label={activeSession.status} />
              <span className="font-mono text-xs text-on-surface-variant">
                {activeSession.subject} · {activeSession.courseClass}
              </span>
            </div>
            <h1 className="font-headline text-2xl font-bold text-on-surface">
              {activeSession.examTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
            {activeSession.status === 'Waiting for Students' && (
              <button
                type="button"
                disabled={startingTest}
                onClick={() => void handleStartTest()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-success text-on-success font-label text-xs font-semibold hover:opacity-95 disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{startingTest ? 'Starting...' : 'Start Test'}</span>
              </button>
            )}
            {activeSession.status !== 'Closed' && (
              <>
                <Link
                  href={`/teacher/examinations/${activeSession.examId}/display`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Classroom QR</span>
                </Link>
                {!confirmStopExam ? (
                  <button
                    type="button"
                    onClick={() => setConfirmStopExam(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-error/40 bg-error-container text-on-error-container font-label text-xs font-semibold hover:opacity-95"
                  >
                    <OctagonX className="w-3.5 h-3.5" />
                    <span>Stop Exam Early</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-error/40 bg-error-container text-on-error-container">
                    <span className="font-label text-xs font-medium">End exam for all students?</span>
                    <button
                      type="button"
                      disabled={stoppingExam}
                      onClick={() => setConfirmStopExam(false)}
                      className="px-2 py-1 rounded bg-surface-container-lowest text-on-surface text-xs font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={stoppingExam}
                      onClick={() => void handleStopExamEarly()}
                      className="px-2.5 py-1 rounded bg-error text-on-error text-xs font-semibold disabled:opacity-50"
                    >
                      {stoppingExam ? 'Stopping...' : 'Confirm Stop'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </header>
      </div>

      {activeSessionSecondsLeft !== null && activeSession.status !== 'Closed' && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
            activeSession.status === 'Waiting for Students'
              ? 'border-warning/35 bg-warning-container text-on-warning-container'
              : 'border-primary/25 bg-primary-container/30 text-on-surface'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {activeSession.status === 'Waiting for Students'
              ? 'Waiting Mode — click Start Test to unlock the exam and begin the countdown.'
              : 'Synchronized Exam Countdown — shared across faculty and student screens.'}
          </span>
          <span
            data-testid="faculty-time-remaining"
            className="font-mono text-sm font-bold tabular-nums"
          >
            Time Remaining: {formatSecondsCompact(activeSessionSecondsLeft)}
            {activeSession.status === 'Waiting for Students' ? ' (Paused)' : ''}
          </span>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}

      <section aria-label="Live Session Counts" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Joined</p>
          <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Waiting</p>
          <p className="font-headline text-2xl font-bold text-warning tabular-nums mt-1">
            {counts.waiting}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">In Progress</p>
          <p className="font-headline text-2xl font-bold text-primary tabular-nums mt-1">
            {counts.inProgress}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Flagged</p>
          <p
            className={`font-headline text-2xl font-bold tabular-nums mt-1 ${
              counts.flagged > 0 ? 'text-error' : 'text-success'
            }`}
          >
            {counts.flagged}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Submitted</p>
          <p className="font-headline text-2xl font-bold text-success tabular-nums mt-1">
            {counts.submitted}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Disconnected</p>
          <p
            className={`font-headline text-2xl font-bold tabular-nums mt-1 ${
              counts.disconnected > 0 ? 'text-error' : 'text-on-surface-variant'
            }`}
          >
            {counts.disconnected}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'waiting', label: `Waiting (${counts.waiting})` },
                  { id: 'flagged', label: `Flagged (${counts.flagged})` },
                  { id: 'in_progress', label: `In Progress (${counts.inProgress})` },
                  { id: 'submitted', label: `Submitted (${counts.submitted})` },
                  { id: 'disconnected', label: `Disconnected (${counts.disconnected})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3 py-1.5 rounded font-label text-xs font-medium transition-colors ${
                    filterTab === tab.id
                      ? (tab.id === 'flagged' && counts.flagged > 0) ||
                        (tab.id === 'disconnected' && counts.disconnected > 0)
                        ? 'bg-error text-on-error'
                        : 'bg-primary text-on-primary'
                      : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex items-center">
                <Search
                  className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student or roll no..."
                  className="pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void fetchSessionsAndRoster(true)}
                aria-label="Refresh student roster"
                className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="p-8 text-center flex flex-col items-center gap-2">
              <ShieldCheck className="w-7 h-7 text-success" />
              <p className="font-title text-sm font-semibold text-on-surface">
                {roster.length === 0
                  ? 'Waiting for students to join via Classroom QR'
                  : 'No students match this filter'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Student
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Status
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Latest Alert / Activity
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Progress
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Strikes
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {filteredStudents.map((stu) => {
                    const active = selectedStudent?.studentId === stu.studentId;
                    const maxStrikes = stu.maxTabWarnings ?? 3;
                    const latestEvent = stu.events[0];
                    const cand = resolveCandidateDisplay(stu.name, stu.rollNo);
                    return (
                      <tr
                        key={stu.studentId}
                        onClick={() => setSelectedStudentId(stu.studentId)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-primary-container/20' : 'hover:bg-surface-container-low/50'
                        }`}
                      >
                        <td className="px-4 py-3.5">
                          <p className="font-body text-sm font-medium text-on-surface">
                            {cand.displayName}
                          </p>
                          {(cand.regNo || stu.rollNo) && (
                            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
                              {cand.regNo || stu.rollNo}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {stu.status === 'Waiting' && (
                            <StatusBadge tone="neutral" label="Waiting" />
                          )}
                          {stu.status === 'Requires Attention' && (
                            <StatusBadge tone="warning" label="Flagged" />
                          )}
                          {stu.status === 'In Progress' && (
                            <StatusBadge tone="secondary" label="In Progress" />
                          )}
                          {stu.status === 'Submitted' && (
                            <StatusBadge tone="success" label="Submitted" />
                          )}
                          {stu.status === 'Disconnected' && (
                            <StatusBadge tone="error" label="Disconnected" />
                          )}
                          {stu.status === 'Not Started' && (
                            <StatusBadge tone="neutral" label="Not Started" />
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {latestEvent ? (
                            <ViolationBadge type={latestEvent.type} title={latestEvent.title} />
                          ) : (
                            <span className="font-body text-xs text-on-surface-variant">
                              {stu.lastActivity}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-body text-xs text-on-surface tabular-nums">
                          {stu.answeredCount} / {stu.totalQuestions}
                        </td>
                        <td
                          className={`px-4 py-3.5 font-mono text-sm text-right tabular-nums ${
                            stu.violationsCount >= maxStrikes
                              ? 'text-error font-bold'
                              : stu.violationsCount > 0
                              ? 'text-warning font-semibold'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {stu.violationsCount} / {maxStrikes}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="xl:col-span-4 flex flex-col gap-5">
          {selectedStudent && (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-outline-variant">
                <div>
                  <h2 className="font-title text-base font-semibold text-on-surface">
                    {resolveCandidateDisplay(selectedStudent.name, selectedStudent.rollNo).displayName}
                  </h2>
                  <p className="font-mono text-xs text-on-surface-variant tabular-nums mt-0.5">
                    {resolveCandidateDisplay(selectedStudent.name, selectedStudent.rollNo).regNo ||
                      selectedStudent.rollNo}{' '}
                    · {selectedStudent.answeredCount}/
                    {selectedStudent.totalQuestions} answered
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded font-mono text-xs font-semibold tabular-nums ${
                    selectedStudent.violationsCount > 0
                      ? 'bg-error-container text-on-error-container'
                      : 'bg-success-container text-on-success-container'
                  }`}
                >
                  {selectedStudent.violationsCount} / {selectedStudent.maxTabWarnings ?? 3} Strikes
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                <h3 className="font-label text-xs font-semibold text-on-surface-variant">
                  Integrity Event Log
                </h3>
                {selectedStudent.events.length === 0 ? (
                  <p className="p-3 rounded bg-surface border border-outline-variant text-xs text-on-surface-variant">
                    No integrity violations recorded.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                    {selectedStudent.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3 rounded border border-outline-variant bg-surface flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <ViolationBadge type={ev.type} title={ev.title} />
                          <span className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                            {ev.timeLabel}
                          </span>
                        </div>
                        <p className="font-body text-xs text-on-surface-variant">{ev.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activityLogs.length > 0 && (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-3">
              <h3 className="font-title text-sm font-semibold text-on-surface">
                Live Classroom Feed
              </h3>
              <ul className="flex flex-col divide-y divide-outline-variant max-h-56 overflow-y-auto">
                {activityLogs.slice(0, 10).map((log) => (
                  <li key={log.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="font-body text-xs text-on-surface">{log.message}</p>
                    <p className="font-mono text-[11px] text-on-surface-variant mt-0.5">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
