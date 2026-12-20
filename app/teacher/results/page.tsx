'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Download,
  Filter,
  Lock,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StatusBadge } from '@/components/status-badge';
import { Examination, PublicClassroomSession, StudentExamResult } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { parseFlexibleDateMs } from '@/lib/date-sort';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

const COURSE_OPTIONS = ['B.Tech', 'M.Tech', 'BCA', 'MCA', 'Diploma', 'Pharmacy'] as const;
const SEMESTER_OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
const ROMAN_BY_SEM: Record<string, string> = {
  '1': 'I',
  '2': 'II',
  '3': 'III',
  '4': 'IV',
  '5': 'V',
  '6': 'VI',
  '7': 'VII',
  '8': 'VIII',
};

interface ConductedExamEntry {
  examId: string;
  slug: string;
  title: string;
  subject: string;
  subjectCode: string;
  courseClass: string;
  dateLabel: string;
  sortDateMs: number;
  totalMarks: number;
  status: string;
  resultsPublished: boolean;
  autoReleaseResultsOnEnd: boolean;
  submittedCount: number;
  session: PublicClassroomSession | null;
  exam: Examination | null;
}

function matchesCourse(courseClass: string, selectedCourse: string): boolean {
  if (!selectedCourse || selectedCourse === 'ALL') return true;
  return courseClass.toLowerCase().includes(selectedCourse.toLowerCase());
}

function matchesSemester(courseClass: string, selectedSem: string): boolean {
  if (!selectedSem || selectedSem === 'ALL') return true;
  const normalized = courseClass.toLowerCase();
  const roman = ROMAN_BY_SEM[selectedSem]?.toLowerCase() ?? '';
  const digitRegex = new RegExp(`(?:sem(?:ester)?\\s*[-—:]?\\s*)${selectedSem}\\b`, 'i');
  const romanRegex = roman
    ? new RegExp(`(?:sem(?:ester)?\\s*[-—:]?\\s*)${roman}\\b`, 'i')
    : null;
  return digitRegex.test(normalized) || (romanRegex ? romanRegex.test(normalized) : false);
}

function ResultsAnalyticsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialExamId = searchParams.get('examId');

  const {
    examinations,
    results: seedResults,
    togglePublishResults,
    setAutoReleaseResults,
    deleteExamination,
  } = usePariksharthi();
  const { authToken } = useFirebase();

  // Filter-first state
  const [courseFilter, setCourseFilter] = useState<string>('');
  const [semesterFilter, setSemesterFilter] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('');
  const [filtersApplied, setFiltersApplied] = useState<boolean>(false);

  const [selectedExamId, setSelectedExamId] = useState<string | null>(initialExamId);
  const [sessions, setSessions] = useState<PublicClassroomSession[]>([]);
  const [liveResults, setLiveResults] = useState<StudentExamResult[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [releaseGateStudent, setReleaseGateStudent] = useState<{
    resultId: string;
    examId: string;
    studentName: string;
    rollNo: string;
  } | null>(null);
  const [releasingFromGate, setReleasingFromGate] = useState<boolean>(false);

  const [sessionsLoading, setSessionsLoading] = useState<boolean>(true);
  const [deletedExamIds, setDeletedExamIds] = useState<Set<string>>(() => new Set());

  const loadSessions = React.useCallback(
    async (fresh = true) => {
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const listRes = await safeFetchJson<{
        sessions?: PublicClassroomSession[];
        deletedExamIds?: string[];
      }>(fresh ? '/api/sessions?fresh=1' : '/api/sessions', {
        cache: 'no-store',
        credentials: 'include',
        headers,
      });
      if (listRes.ok) {
        const deletedList = listRes.data?.deletedExamIds ?? [];
        const deletedSet = new Set(deletedList);
        setDeletedExamIds((prev) => {
          const merged = new Set(prev);
          for (const id of deletedList) merged.add(id);
          return merged;
        });
        for (const id of deletedList) {
          deleteExamination(id);
        }
        const list = (listRes.data?.sessions ?? []).filter((s) => !deletedSet.has(s.examId));
        setSessions(list);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('pariksharthi:sessions-synced', {
              detail: {
                activeCount: list.filter((s) => s.status !== 'Closed').length,
                sessions: list,
              },
            })
          );
        }
      }
      setSessionsLoading(false);
    },
    [authToken, deleteExamination]
  );

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void loadSessions(true);
    }, 0);
    const onSessionsChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ deletedExamId?: string }>).detail;
      if (detail?.deletedExamId) {
        const removedId = detail.deletedExamId;
        setDeletedExamIds((prev) => {
          const next = new Set(prev);
          next.add(removedId);
          return next;
        });
        setSessions((prev) => prev.filter((s) => s.examId !== removedId));
        setSelectedExamId((prev) => (prev === removedId ? null : prev));
      }
      void loadSessions(true);
    };
    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        void loadSessions(true);
      }
    };
    window.addEventListener('pariksharthi:sessions-changed', onSessionsChanged);
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener('pariksharthi:sessions-changed', onSessionsChanged);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [loadSessions]);

  // Combine completed examinations (non-deleted closed server sessions + confirmed completed store exams) sorted newest-first
  const conductedExams = useMemo<ConductedExamEntry[]>(() => {
    const byExamId = new Map<string, ConductedExamEntry>();
    const activeExamIds = new Set(
      sessions.filter((s) => s.status !== 'Closed').map((s) => s.examId)
    );

    // Wait until the server check finishes so deleted exams cannot flash in and disappear
    if (!sessionsLoading) {
      for (const ex of examinations) {
        if (deletedExamIds.has(ex.id)) continue;
        if (ex.status !== 'Completed') continue;
        if (activeExamIds.has(ex.id)) continue;
        const seedCount = seedResults.filter((r) => r.examId === ex.id).length;
        byExamId.set(ex.id, {
          examId: ex.id,
          slug: ex.slug,
          title: ex.title,
          subject: ex.subject,
          subjectCode: ex.subjectCode,
          courseClass: ex.courseClass,
          dateLabel: ex.dateLabel,
          sortDateMs: parseFlexibleDateMs(ex.isoDate, parseFlexibleDateMs(ex.dateLabel, 0)),
          totalMarks: ex.totalMarks,
          status: 'Completed',
          resultsPublished: ex.resultsPublished,
          autoReleaseResultsOnEnd: ex.autoReleaseResultsOnEnd ?? false,
          submittedCount: seedCount,
          session: null,
          exam: ex,
        });
      }
    }

    for (const sess of sessions) {
      if (deletedExamIds.has(sess.examId)) continue;
      // Only show ended / closed exams in Results & Analytics (Waiting/Live stay in Live Monitoring)
      if (sess.status !== 'Closed') continue;
      const existing = byExamId.get(sess.examId);
      const sessDateLabel = new Date(sess.createdAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      const existingMs = existing?.sortDateMs ?? 0;
      const sortDateMs = Math.max(sess.createdAt, existingMs);

      byExamId.set(sess.examId, {
        examId: sess.examId,
        slug: existing?.slug ?? sess.subjectCode.toLowerCase(),
        title: sess.examTitle,
        subject: sess.subject,
        subjectCode: sess.subjectCode,
        courseClass: sess.courseClass,
        dateLabel: existing?.dateLabel ?? sessDateLabel,
        sortDateMs,
        totalMarks: sess.totalMarks,
        status: 'Completed',
        resultsPublished: sess.resultsPublished,
        autoReleaseResultsOnEnd: sess.autoReleaseResultsOnEnd,
        submittedCount:
          sess.submittedCount > 0 ? sess.submittedCount : existing?.submittedCount ?? 0,
        session: sess,
        exam: existing?.exam ?? null,
      });
    }

    return Array.from(byExamId.values()).sort((a, b) => b.sortDateMs - a.sortDateMs);
  }, [examinations, sessions, seedResults, deletedExamIds, sessionsLoading]);

  const availableSubjects = useMemo(
    () => Array.from(new Set(conductedExams.map((e) => e.subject))).sort(),
    [conductedExams]
  );

  const hasAnySelection = Boolean(courseFilter || semesterFilter || subjectFilter);

  const filteredConductedExams = useMemo(() => {
    const base = filtersApplied
      ? conductedExams.filter((entry) => {
          if (!matchesCourse(entry.courseClass, courseFilter)) return false;
          if (!matchesSemester(entry.courseClass, semesterFilter)) return false;
          if (subjectFilter && subjectFilter !== 'ALL' && entry.subject !== subjectFilter) {
            return false;
          }
          return true;
        })
      : conductedExams;
    return [...base].sort((a, b) => {
      const aDone = a.status === 'Completed' ? 1 : 0;
      const bDone = b.status === 'Completed' ? 1 : 0;
      if (aDone !== bDone) return bDone - aDone;
      return b.sortDateMs - a.sortDateMs;
    });
  }, [conductedExams, filtersApplied, courseFilter, semesterFilter, subjectFilter]);

  const selectedEntry = useMemo(
    () =>
      selectedExamId
        ? conductedExams.find((e) => e.examId === selectedExamId) ?? null
        : null,
    [conductedExams, selectedExamId]
  );

  const matchedSession = selectedEntry?.session ?? null;

  useEffect(() => {
    if (!matchedSession?.id) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const loadDetails = async () => {
      const res = await safeFetchJson<{ results?: StudentExamResult[] }>(
        `/api/sessions/${matchedSession.id}`,
        { cache: 'no-store', credentials: 'include', headers }
      );
      if (active && res.ok) {
        setLiveResults(res.data?.results ?? []);
      }
    };
    void loadDetails();
    return () => {
      active = false;
    };
  }, [matchedSession?.id, authToken]);

  const displayedResults = useMemo(() => {
    if (!selectedEntry) return [];
    if (matchedSession && liveResults.length > 0) return liveResults;
    return seedResults.filter((r) => r.examId === selectedEntry.examId);
  }, [selectedEntry, matchedSession, liveResults, seedResults]);

  const distribution = useMemo(() => {
    const buckets = [
      { range: '0–20%', count: 0, barClass: 'bg-error-container border border-error' },
      { range: '21–40%', count: 0, barClass: 'bg-secondary-container' },
      { range: '41–60%', count: 0, barClass: 'bg-secondary' },
      { range: '61–80%', count: 0, barClass: 'bg-primary' },
      { range: '81–100%', count: 0, barClass: 'bg-success' },
    ];
    for (const r of displayedResults) {
      if (r.percentage <= 20) buckets[0].count += 1;
      else if (r.percentage <= 40) buckets[1].count += 1;
      else if (r.percentage <= 60) buckets[2].count += 1;
      else if (r.percentage <= 80) buckets[3].count += 1;
      else buckets[4].count += 1;
    }
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return buckets.map((b) => ({
      ...b,
      height: b.count === 0 ? '6%' : `${Math.max(14, Math.round((b.count / maxCount) * 95))}%`,
    }));
  }, [displayedResults]);

  const isPublished = selectedEntry?.resultsPublished ?? false;
  const autoReleaseEnabled = selectedEntry?.autoReleaseResultsOnEnd ?? false;

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltersApplied(true);
    setSelectedExamId(null);
    setLiveResults([]);
  };

  const handleResetFilters = () => {
    setCourseFilter('');
    setSemesterFilter('');
    setSubjectFilter('');
    setFiltersApplied(false);
    setSelectedExamId(null);
    setLiveResults([]);
  };

  const handleExportCsv = () => {
    if (!selectedEntry) return;
    const header = ['Student', 'Roll Number', 'Score', 'Total', 'Percentage', 'Status', 'Receipt ID'];
    const rows = displayedResults.map((r) => {
      const cand = resolveCandidateDisplay(r.studentName, r.rollNo);
      return [
        `"${cand.displayName.replace(/"/g, '""')}"`,
        cand.regNo || r.rollNo,
        String(r.obtainedMarks),
        String(r.totalMarks),
        `${r.percentage}%`,
        r.passed ? 'Pass' : 'Fail',
        r.receiptId,
      ];
    });
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedEntry.slug}_results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildDetailHref = (r: StudentExamResult) => {
    const qs = new URLSearchParams();
    qs.set('examId', r.examId || selectedEntry?.examId || '');
    if (matchedSession?.id) {
      qs.set('sessionId', matchedSession.id);
    }
    return `/teacher/results/${encodeURIComponent(r.id || r.studentId)}?${qs.toString()}`;
  };

  const handleViewStudentResultClick = (r: StudentExamResult) => {
    if (!isPublished) {
      setReleaseGateStudent({
        resultId: r.id || r.studentId,
        examId: r.examId || selectedEntry?.examId || '',
        studentName: r.studentName,
        rollNo: r.rollNo,
      });
      return;
    }
    router.push(buildDetailHref(r));
  };

  const handleReleaseAndOpenStudent = async () => {
    if (!selectedEntry || !releaseGateStudent || releasingFromGate) return;
    setReleasingFromGate(true);
    try {
      if (!isPublished) {
        togglePublishResults(selectedEntry.examId);
        if (matchedSession?.id) {
          const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
            `/api/sessions/${matchedSession.id}`,
            {
              method: 'PATCH',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
              body: JSON.stringify({ resultsPublished: true }),
            }
          );
          if (res.ok && res.data?.session) {
            setSessions((prev) =>
              prev.map((s) => (s.id === res.data!.session!.id ? res.data!.session! : s))
            );
          }
        }
      }
      const target = releaseGateStudent;
      setReleaseGateStudent(null);
      const qs = new URLSearchParams();
      qs.set('examId', target.examId);
      if (matchedSession?.id) {
        qs.set('sessionId', matchedSession.id);
      }
      router.push(`/teacher/results/${encodeURIComponent(target.resultId)}?${qs.toString()}`);
    } finally {
      setReleasingFromGate(false);
    }
  };

  const handleReleaseToggle = async () => {
    if (!selectedEntry) return;
    const nextPublished = !isPublished;
    togglePublishResults(selectedEntry.examId);
    if (matchedSession?.id) {
      const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
        `/api/sessions/${matchedSession.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ resultsPublished: nextPublished }),
        }
      );
      if (res.ok && res.data?.session) {
        setSessions((prev) =>
          prev.map((s) => (s.id === res.data!.session!.id ? res.data!.session! : s))
        );
      }
    }
    showTempNotice(
      nextPublished ? 'Results released to students.' : 'Results hidden from Student Portal.'
    );
  };

  const handleAutoReleaseChange = async (checked: boolean) => {
    if (!selectedEntry) return;
    setAutoReleaseResults(selectedEntry.examId, checked);
    if (matchedSession?.id) {
      const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
        `/api/sessions/${matchedSession.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ autoReleaseResultsOnEnd: checked }),
        }
      );
      if (res.ok && res.data?.session) {
        setSessions((prev) =>
          prev.map((s) => (s.id === res.data!.session!.id ? res.data!.session! : s))
        );
      }
    }
    showTempNotice(
      checked
        ? 'Auto-release enabled: students receive results automatically after exam duration completes.'
        : 'Auto-release disabled. Release results manually when ready.'
    );
  };

  // Stage 2: Selected Examination Detailed Results & Analytics
  if (selectedEntry) {
    return (
      <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        <div>
          <button
            type="button"
            onClick={() => {
              setSelectedExamId(null);
              setLiveResults([]);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Conducted Examinations</span>
          </button>

          <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="font-label text-xs text-on-surface-variant">
                {selectedEntry.subject} · {selectedEntry.courseClass} · {selectedEntry.dateLabel}
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface mt-1">
                {selectedEntry.title}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={displayedResults.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void handleReleaseToggle()}
                className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 whitespace-nowrap"
              >
                {isPublished ? 'Results Released (Hide)' : 'Release Results'}
              </button>
            </div>
          </header>
        </div>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoReleaseEnabled}
              onChange={(e) => void handleAutoReleaseChange(e.target.checked)}
              className="w-4 h-4 rounded text-primary focus:ring-primary border-outline"
            />
            <span className="font-body text-sm text-on-surface">
              Auto-release results to students automatically after exam duration completes
            </span>
          </label>
          <StatusBadge
            tone={isPublished ? 'success' : 'neutral'}
            label={isPublished ? 'Released to Students' : 'Pending Release'}
          />
        </section>

        {notice && (
          <div
            role="status"
            className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
            <p className="font-label text-xs text-on-surface-variant">Submissions</p>
            <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-1">
              {displayedResults.length}
            </p>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
            <p className="font-label text-xs text-on-surface-variant">Average Score</p>
            <p className="font-headline text-2xl font-bold text-primary tabular-nums mt-1">
              {displayedResults.length > 0
                ? (
                    displayedResults.reduce((acc, r) => acc + r.obtainedMarks, 0) /
                    displayedResults.length
                  ).toFixed(1)
                : '0.0'}{' '}
              / {selectedEntry.totalMarks}
            </p>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
            <p className="font-label text-xs text-on-surface-variant">Highest Score</p>
            <p className="font-headline text-2xl font-bold text-success tabular-nums mt-1">
              {displayedResults.length > 0
                ? Math.max(...displayedResults.map((r) => r.obtainedMarks))
                : 0}{' '}
              / {selectedEntry.totalMarks}
            </p>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
            <p className="font-label text-xs text-on-surface-variant">Lowest Score</p>
            <p className="font-headline text-2xl font-bold text-on-surface-variant tabular-nums mt-1">
              {displayedResults.length > 0
                ? Math.min(...displayedResults.map((r) => r.obtainedMarks))
                : 0}{' '}
              / {selectedEntry.totalMarks}
            </p>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
            <p className="font-label text-xs text-on-surface-variant">Pass Rate</p>
            <p className="font-headline text-2xl font-bold text-success tabular-nums mt-1">
              {displayedResults.length > 0
                ? (
                    (displayedResults.filter((r) => r.passed).length / displayedResults.length) *
                    100
                  ).toFixed(1)
                : '0.0'}
              %
            </p>
          </div>
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <h2 className="font-title text-base font-semibold text-on-surface">Score Distribution</h2>
          <div className="grid grid-cols-5 gap-4 items-end h-36 border-b border-outline-variant pb-2">
            {distribution.map((item) => (
              <div
                key={item.range}
                className="flex flex-col items-center gap-1.5 h-full justify-end"
              >
                <span className="font-label text-xs font-medium tabular-nums">{item.count}</span>
                <div
                  className={`w-full max-w-[48px] rounded-t ${item.barClass}`}
                  style={{ height: item.height }}
                />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-5 gap-4 text-center font-body text-xs text-on-surface-variant">
            {distribution.map((item) => (
              <span key={item.range}>{item.range}</span>
            ))}
          </div>
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Student-Wise Results
            </h2>
          </div>
          {displayedResults.length === 0 ? (
            <div className="p-8 text-center text-sm text-on-surface-variant">
              No student submissions recorded for this examination yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-5 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Student
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Roll Number
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Score
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Percentage
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Status
                    </th>
                    <th className="px-5 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {displayedResults.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-container-low/50 transition-colors">
                      <td className="px-5 py-3.5 font-body text-sm font-medium text-on-surface">
                        {resolveCandidateDisplay(r.studentName, r.rollNo).displayName}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-on-surface-variant tabular-nums">
                        {resolveCandidateDisplay(r.studentName, r.rollNo).regNo || r.rollNo}
                      </td>
                      <td className="px-4 py-3.5 font-body text-sm text-on-surface text-right tabular-nums">
                        {r.obtainedMarks} / {r.totalMarks}
                      </td>
                      <td className="px-4 py-3.5 font-body text-sm text-on-surface text-right tabular-nums">
                        {r.percentage.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          tone={r.passed ? 'success' : 'error'}
                          label={r.passed ? 'Pass' : 'Fail'}
                        />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleViewStudentResultClick(r)}
                          className="font-label text-xs font-medium text-primary hover:underline whitespace-nowrap"
                        >
                          View Result
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {releaseGateStudent && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="release-required-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/50"
          >
            <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md shadow-xl p-6 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 text-warning">
                  <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h2
                    id="release-required-title"
                    className="font-headline text-lg font-bold text-on-surface"
                  >
                    Results Not Released
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setReleaseGateStudent(null)}
                  aria-label="Close popup"
                  className="p-1 rounded text-on-surface-variant hover:bg-surface-container-low"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded border border-warning/30 bg-warning-container text-on-warning-container text-sm font-medium flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Release the result to view the result of the student</span>
              </div>

              <p className="font-body text-xs text-on-surface-variant">
                Candidate:{' '}
                <strong className="text-on-surface">
                  {
                    resolveCandidateDisplay(
                      releaseGateStudent.studentName,
                      releaseGateStudent.rollNo
                    ).formatted
                  }
                </strong>
                . Releasing results makes question-by-question responses and scores visible.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => setReleaseGateStudent(null)}
                  disabled={releasingFromGate}
                  className="px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={releasingFromGate}
                  onClick={() => void handleReleaseAndOpenStudent()}
                  className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                >
                  {releasingFromGate ? 'Releasing...' : 'Release Results'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  // Stage 1: Select Criteria First -> Display Conducted Exams Sorted Newest on Top
  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">
            Results &amp; Analytics
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Completed and ended examinations appear here immediately, sorted newest first. Use filters to narrow down.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSessions(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-xs font-medium text-on-surface hover:border-primary self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </header>

      <form
        onSubmit={handleApplyFilters}
        className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Course</span>
            <select
              value={courseFilter}
              onChange={(e) => {
                setCourseFilter(e.target.value);
                if (e.target.value) setFiltersApplied(true);
              }}
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
            >
              <option value="">Select Course</option>
              <option value="ALL">All Courses</option>
              {COURSE_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Semester</span>
            <select
              value={semesterFilter}
              onChange={(e) => {
                setSemesterFilter(e.target.value);
                if (e.target.value) setFiltersApplied(true);
              }}
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
            >
              <option value="">Select Semester</option>
              <option value="ALL">All Semesters</option>
              {SEMESTER_OPTIONS.map((sem) => (
                <option key={sem} value={sem}>
                  Semester {sem}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Subject</span>
            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                if (e.target.value) setFiltersApplied(true);
              }}
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
            >
              <option value="">Select Subject</option>
              <option value="ALL">All Subjects</option>
              {availableSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          {filtersApplied && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="submit"
            disabled={!hasAnySelection}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95 disabled:opacity-50"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Show Conducted Exams</span>
          </button>
        </div>
      </form>

      {sessionsLoading && filteredConductedExams.length === 0 ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-10 text-center text-sm text-on-surface-variant">
          Loading completed examinations...
        </section>
      ) : filteredConductedExams.length === 0 ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <p className="font-title text-base font-semibold text-on-surface">
            {filtersApplied
              ? 'No conducted examinations match the selected criteria'
              : 'No completed or conducted examinations yet'}
          </p>
          {filtersApplied ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-4 py-2 rounded border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              Reset Filters
            </button>
          ) : (
            <p className="font-body text-xs text-on-surface-variant max-w-md">
              Once an examination session is stopped, closed, or reaches its end time, it automatically moves here for grading and publishing.
            </p>
          )}
        </section>
      ) : (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Conducted Examinations ({filteredConductedExams.length})
            </h2>
            <span className="inline-flex items-center gap-1 font-label text-xs text-on-surface-variant">
              <Calendar className="w-3.5 h-3.5" />
              <span>Completed exams first · newest on top</span>
            </span>
          </div>

          <div className="divide-y divide-outline-variant">
            {filteredConductedExams.map((entry) => (
              <button
                key={entry.examId}
                type="button"
                onClick={() => {
                  setSelectedExamId(entry.examId);
                  setLiveResults([]);
                }}
                className="w-full text-left px-5 py-4 hover:bg-surface-container-low/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 group"
              >
                <div className="min-w-0 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-primary tabular-nums">
                      {entry.dateLabel}
                    </span>
                    <span className="text-on-surface-variant text-xs">·</span>
                    <span className="font-body text-xs text-on-surface-variant">
                      {entry.courseClass}
                    </span>
                  </div>
                  <p className="font-title text-base font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                    {entry.title}
                  </p>
                  <p className="font-body text-xs text-on-surface-variant">
                    {entry.subject} · {entry.totalMarks} Marks · {entry.submittedCount} submission{entry.submittedCount === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <StatusBadge
                    tone={entry.status === 'Completed' ? 'primary' : 'secondary'}
                    label={entry.status}
                  />
                  <StatusBadge
                    tone={entry.resultsPublished ? 'success' : 'neutral'}
                    label={entry.resultsPublished ? 'Released' : 'Pending Release'}
                  />
                  <ChevronRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

export default function ResultsAnalyticsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <p className="font-body text-sm text-on-surface-variant">Loading examination results...</p>
        </main>
      }
    >
      <ResultsAnalyticsContent />
    </Suspense>
  );
}
