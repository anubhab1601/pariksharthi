'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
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

function ViolationChip({ type, title }: { type?: AntiCheatViolationType; title: string }) {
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

export default function ExamMonitorPage() {
  const params = useParams<{ id: string }>();
  const { examinations, updateExamination } = usePariksharthi();
  const { authToken } = useFirebase();

  const exam = examinations.find((e) => e.id === params.id);
  const targetExamId = exam?.id ?? params.id;

  const [session, setSession] = useState<PublicClassroomSession | null>(null);
  const [liveStudents, setLiveStudents] = useState<LiveSessionStudent[]>([]);
  const [activityLogs, setActivityLogs] = useState<
    Array<{ id: string; timestamp: number; message: string }>
  >([]);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [confirmStopExam, setConfirmStopExam] = useState(false);
  const [stoppingExam, setStoppingExam] = useState(false);
  const [startingTest, setStartingTest] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const sessionId = exam?.activeSessionId;

  const syncSessionState = useCallback((latest: PublicClassroomSession | null) => {
    const now = Date.now();
    if (latest && typeof latest.serverNow === 'number') {
      setClockOffsetMs(computeClockOffsetMs(latest.serverNow, now));
    }
    setClockNow(now);
    setSession(latest);
  }, []);

  const fetchLive = useCallback(async () => {
    const authHeaders: HeadersInit = authToken
      ? { Authorization: `Bearer ${authToken}` }
      : {};
    let targetSessionId = sessionId;
    if (!targetSessionId && targetExamId) {
      const listRes = await safeFetchJson<{ sessions?: PublicClassroomSession[] }>(
        '/api/sessions',
        { cache: 'no-store', credentials: 'include', headers: authHeaders }
      );
      if (listRes.ok && listRes.data?.sessions) {
        const matched = listRes.data.sessions.find((s) => s.examId === targetExamId);
        targetSessionId = matched?.id;
      }
    }
    if (!targetSessionId) return;

    const res = await safeFetchJson<{
      session?: PublicClassroomSession;
      liveStudents?: LiveSessionStudent[];
      activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
    }>(`/api/sessions/${targetSessionId}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: authHeaders,
    });

    if (res.ok && res.data) {
      const latest = res.data.session ?? null;
      syncSessionState(latest);
      setLiveStudents(res.data.liveStudents ?? []);
      setActivityLogs(res.data.activityLogs ?? []);
      if (latest?.status === 'Closed' && exam) {
        updateExamination(exam.id, {
          status: 'Completed',
          resultsPublished: latest.resultsPublished,
        });
        window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      }
    }
  }, [authToken, exam, targetExamId, sessionId, updateExamination, syncSessionState]);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void fetchLive();
    }, 0);
    if (session?.status === 'Closed') {
      return () => {
        window.clearTimeout(initial);
      };
    }
    const pollIntervalMs = session?.status === 'Waiting for Students' ? 3000 : 8000;
    const timer = window.setInterval(() => {
      void fetchLive();
    }, pollIntervalMs);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [fetchLive, session?.status]);

  const isLiveSession = Boolean(session?.status === 'Live' && session?.durationEndAt);
  useEffect(() => {
    if (!isLiveSession) return;
    const tick = window.setInterval(() => {
      setClockNow(Date.now());
    }, 250);
    return () => window.clearInterval(tick);
  }, [isLiveSession]);

  const sharedSecondsLeft = session
    ? computeSynchronizedSecondsLeft({
        durationEndAt: session.durationEndAt,
        clockOffsetMs,
        fallbackDurationMinutes: session.durationMinutes || exam?.durationMinutes || 30,
        status: session.status,
        clientNow: clockNow,
      })
    : null;

  const baseRoster = liveStudents;

  const counts = useMemo(() => {
    const waiting = baseRoster.filter((s) => s.status === 'Waiting').length;
    const flagged = baseRoster.filter(
      (s) => s.status === 'Requires Attention' || s.violationsCount > 0
    ).length;
    const attempting = baseRoster.filter(
      (s) => s.status === 'In Progress' || s.status === 'Requires Attention'
    ).length;
    const submitted = baseRoster.filter((s) => s.status === 'Submitted').length;
    const disconnected = baseRoster.filter((s) => s.status === 'Disconnected').length;
    return { total: baseRoster.length, waiting, flagged, attempting, submitted, disconnected };
  }, [baseRoster]);

  const filteredRoster = useMemo(() => {
    return baseRoster.filter((s) => {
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
  }, [baseRoster, filterTab, searchQuery]);

  const selectedStudent =
    baseRoster.find((s) => s.studentId === selectedStudentId) ??
    filteredRoster[0] ??
    baseRoster[0] ??
    null;

  const handleStartTest = async () => {
    if (!session || startingTest) return;
    setStartingTest(true);
    const res = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
      `/api/sessions/${session.id}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ status: 'Live' }),
      }
    );
    if (res.ok && res.data?.session) {
      syncSessionState(res.data.session);
      if (exam) {
        updateExamination(exam.id, { status: 'Live' });
      }
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      setStatusBanner('Examination started live. Synchronized countdown is active for all students.');
    } else if (res.error) {
      setStatusBanner(res.error);
    }
    setStartingTest(false);
  };

  const handleStopExamEarly = async () => {
    if (!session || stoppingExam) return;
    setStoppingExam(true);
    const res = await safeFetchJson<{
      session?: PublicClassroomSession;
      liveStudents?: LiveSessionStudent[];
      activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
      error?: string;
    }>(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ stopEarly: true, status: 'Closed' }),
    });

    if (res.ok && res.data?.session) {
      syncSessionState(res.data.session);
      if (res.data.liveStudents) setLiveStudents(res.data.liveStudents);
      if (res.data.activityLogs) setActivityLogs(res.data.activityLogs);
      if (exam) {
        updateExamination(exam.id, {
          status: 'Completed',
          resultsPublished: res.data.session.resultsPublished,
        });
      }
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      setStatusBanner(
        res.data.session.resultsPublished
          ? 'Examination stopped early. Active attempts were submitted and results were auto-released.'
          : 'Examination stopped early. All active student attempts have been submitted and graded.'
      );
    } else {
      setStatusBanner(res.error || 'Unable to stop the examination right now.');
    }
    setConfirmStopExam(false);
    setStoppingExam(false);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <div>
        <Link
          href="/teacher/live-monitoring"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Ongoing Examinations</span>
        </Link>

        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <LiveIndicatorBadge label={session?.status ?? exam?.status ?? 'Live'} />
              <span className="font-mono text-xs text-on-surface-variant">
                {exam?.subject ?? session?.subject ?? 'Examination'} ·{' '}
                {exam?.courseClass ?? session?.courseClass ?? ''}
              </span>
            </div>
            <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface mt-1">
              {exam?.title ?? session?.examTitle ?? 'Live Classroom Monitoring'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {session && session.status === 'Waiting for Students' && (
              <button
                type="button"
                disabled={startingTest}
                onClick={() => void handleStartTest()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-success text-on-success font-label text-xs font-semibold hover:opacity-95 disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{startingTest ? 'Starting...' : 'Start Test'}</span>
              </button>
            )}
            {session && session.status !== 'Closed' && (
              <>
                <Link
                  href={`/teacher/examinations/${targetExamId}/display`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Classroom QR Display</span>
                </Link>
                {!confirmStopExam ? (
                  <button
                    type="button"
                    onClick={() => setConfirmStopExam(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded border border-error/40 bg-error-container text-on-error-container font-label text-xs font-semibold hover:opacity-95"
                  >
                    <OctagonX className="w-4 h-4" />
                    <span>Stop Exam Early</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-error/40 bg-error-container text-on-error-container">
                    <span className="font-label text-xs font-medium">Stop exam now?</span>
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
            <Link
              href={`/teacher/examinations/${targetExamId}/results`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <CheckCircle2 className="w-4 h-4 text-success" />
              <span>Results &amp; Evaluation</span>
            </Link>
          </div>
        </header>
      </div>

      {session && sharedSecondsLeft !== null && session.status !== 'Closed' && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
            session.status === 'Waiting for Students'
              ? 'border-warning/35 bg-warning-container text-on-warning-container'
              : 'border-primary/25 bg-primary-container/30 text-on-surface'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {session.status === 'Waiting for Students'
              ? 'Waiting Mode — click Start Test to begin the synchronized exam countdown.'
              : 'Synchronized Main Countdown — matched with every student exam screen.'}
          </span>
          <span
            data-testid="faculty-time-remaining"
            className="font-mono text-sm font-bold tabular-nums"
          >
            Time Remaining: {formatSecondsCompact(sharedSecondsLeft)}
            {session.status === 'Waiting for Students' ? ' (Paused)' : ''}
          </span>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex flex-wrap items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusBanner}</span>
          </span>
          {session?.status === 'Closed' && (
            <Link
              href={`/teacher/results?examId=${encodeURIComponent(targetExamId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>View Results &amp; Reports</span>
            </Link>
          )}
        </div>
      )}

      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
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
            {counts.attempting}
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
                  { id: 'in_progress', label: `In Progress (${counts.attempting})` },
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
                <Search className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student or roll no..."
                  className="pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs text-on-surface"
                />
              </div>
              <button
                type="button"
                onClick={() => void fetchLive()}
                aria-label="Refresh monitor"
                className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-primary"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {filteredRoster.length === 0 ? (
            <div className="p-8 text-center flex flex-col items-center gap-2">
              <ShieldCheck className="w-7 h-7 text-success" />
              <p className="text-sm text-on-surface-variant">
                {baseRoster.length === 0
                  ? 'Waiting for students to scan the classroom QR code and join.'
                  : 'No students match this filter.'}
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
                      Alert / Activity
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Answered
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Strikes
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {filteredRoster.map((stu) => {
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
                          <StatusBadge
                            tone={
                              stu.status === 'Submitted'
                                ? 'success'
                                : stu.status === 'Requires Attention'
                                ? 'warning'
                                : stu.status === 'Disconnected'
                                ? 'error'
                                : 'secondary'
                            }
                            label={stu.status === 'Requires Attention' ? 'Flagged' : stu.status}
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          {latestEvent ? (
                            <ViolationChip type={latestEvent.type} title={latestEvent.title} />
                          ) : (
                            <span className="font-mono text-xs text-on-surface-variant">
                              {stu.lastActivity}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-body text-xs text-on-surface tabular-nums">
                          {stu.answeredCount} / {stu.totalQuestions}
                        </td>
                        <td
                          className={`px-4 py-3.5 font-mono text-xs text-right tabular-nums ${
                            stu.violationsCount > 0
                              ? 'text-error font-semibold'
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
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-outline-variant">
                <div>
                  <h2 className="font-title text-base font-semibold text-on-surface">
                    {resolveCandidateDisplay(selectedStudent.name, selectedStudent.rollNo).displayName}
                  </h2>
                  <p className="font-mono text-xs text-on-surface-variant">
                    {resolveCandidateDisplay(selectedStudent.name, selectedStudent.rollNo).regNo ||
                      selectedStudent.rollNo}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-error tabular-nums">
                  {selectedStudent.violationsCount}/{selectedStudent.maxTabWarnings ?? 3} Strikes
                </span>
              </div>

              {selectedStudent.events.length === 0 ? (
                <p className="text-xs text-on-surface-variant">
                  No anti-cheat alerts recorded for this student.
                </p>
              ) : (
                <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
                  {selectedStudent.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded border border-outline-variant bg-surface flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <ViolationChip type={ev.type} title={ev.title} />
                        <span className="font-mono text-[11px] text-on-surface-variant">
                          {ev.timeLabel}
                        </span>
                      </div>
                      <p className="font-body text-xs text-on-surface-variant">{ev.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Session Event Feed
            </h2>
            {activityLogs.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                QR joins, anti-cheat alerts, and submissions appear here in real time.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-outline-variant">
                {activityLogs.slice(0, 10).map((log) => (
                  <li key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="font-body text-xs text-on-surface">{log.message}</p>
                    <p className="font-mono text-[11px] text-on-surface-variant mt-0.5">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
