'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  Bell,
  CheckCircle2,
  QrCode,
  Target,
  TrendingUp,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StudentHistoryRecord, StudentPublishedResultItem } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { parseFlexibleDateMs } from '@/lib/date-sort';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import { isNamePlaceholderOrRegNo } from '@/lib/candidate-label';

interface CompletedPerformanceRow {
  id: string;
  title: string;
  subjectCode: string;
  dateLabel: string;
  sortDateMs: number;
  resultsPublished: boolean;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  href: string;
}

export default function StudentDashboardPage() {
  const { studentProfile, studentHistory, studentPublishedResults } = usePariksharthi();
  const { authReady, authToken } = useFirebase();
  const [liveResults, setLiveResults] = useState<StudentPublishedResultItem[]>([]);
  const [liveHistory, setLiveHistory] = useState<StudentHistoryRecord[]>([]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const loadResults = async () => {
      const qs = studentProfile.rollNo
        ? `?rollNo=${encodeURIComponent(studentProfile.rollNo)}`
        : '';
      const [res, histRes] = await Promise.all([
        safeFetchJson<{ results?: StudentPublishedResultItem[] }>(
          `/api/student/results${qs}`,
          { cache: 'no-store', credentials: 'include', headers }
        ),
        safeFetchJson<{ history?: StudentHistoryRecord[] }>(
          `/api/student/history${qs}`,
          { cache: 'no-store', credentials: 'include', headers }
        ),
      ]);
      if (active && res.ok && res.data?.results) {
        setLiveResults(res.data.results);
      }
      if (active && histRes.ok && histRes.data?.history) {
        setLiveHistory(histRes.data.history);
      }
    };
    void loadResults();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadResults();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadResults();
    }, 15000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [authReady, studentProfile.rollNo, authToken]);

  const needsFullName = isNamePlaceholderOrRegNo(
    studentProfile.fullName,
    studentProfile.rollNo,
    studentProfile.email
  );
  const firstName = needsFullName
    ? 'Student'
    : studentProfile.fullName.split(/\s+/)[0] || studentProfile.fullName;

  const allPublishedResults = useMemo(() => {
    const seen = new Set(liveResults.map((r) => r.id));
    return [
      ...liveResults,
      ...studentPublishedResults.filter((r) => !seen.has(r.id)),
    ].sort((a, b) => {
      const msA = a.publishedAtMs ?? parseFlexibleDateMs(a.publishedDate, 0);
      const msB = b.publishedAtMs ?? parseFlexibleDateMs(b.publishedDate, 0);
      return msB - msA;
    });
  }, [liveResults, studentPublishedResults]);

  const completedRows = useMemo<CompletedPerformanceRow[]>(() => {
    const byKey = new Map<string, CompletedPerformanceRow>();

    for (const item of studentHistory) {
      byKey.set(item.examId, {
        id: item.id,
        title: item.title,
        subjectCode: item.subjectCode,
        dateLabel: item.attemptDate,
        sortDateMs: item.submittedAtMs ?? parseFlexibleDateMs(item.attemptDate, 0),
        resultsPublished: item.resultsPublished ?? true,
        obtainedMarks: item.obtainedMarks,
        totalMarks: item.totalMarks,
        percentage: item.percentage,
        passed: item.passed,
        href: item.resultId ? `/student/results/${item.resultId}` : '/student/results',
      });
    }

    for (const h of liveHistory) {
      const published = h.resultsPublished !== false;
      const attemptKey = h.id.replace(/^hist-/, '');
      byKey.set(attemptKey, {
        id: h.id,
        title: h.title,
        subjectCode: h.subjectCode,
        dateLabel: h.attemptDate,
        sortDateMs: h.submittedAtMs ?? parseFlexibleDateMs(h.attemptDate, 0),
        resultsPublished: published,
        obtainedMarks: h.obtainedMarks,
        totalMarks: h.totalMarks,
        percentage: h.percentage,
        passed: h.passed,
        href: published ? '/student/results' : '/student/history',
      });
    }

    for (const res of liveResults) {
      const attemptKey = res.id.replace(/^res-/, '');
      byKey.set(attemptKey, {
        id: res.id,
        title: res.title,
        subjectCode: res.subjectCode,
        dateLabel: res.publishedDate,
        sortDateMs: res.publishedAtMs ?? parseFlexibleDateMs(res.publishedDate, 0),
        resultsPublished: true,
        obtainedMarks: res.obtainedMarks,
        totalMarks: res.totalMarks,
        percentage: res.percentage,
        passed: res.passed,
        href: '/student/results',
      });
    }

    return Array.from(byKey.values()).sort((a, b) => b.sortDateMs - a.sortDateMs);
  }, [studentHistory, liveHistory, liveResults]);

  const stats = useMemo(() => {
    const examsCompleted = completedRows.length;
    const gradedRows = completedRows.filter((r) => r.resultsPublished);
    const avgScore =
      gradedRows.length > 0
        ? gradedRows.reduce((sum, r) => sum + r.percentage, 0) / gradedRows.length
        : 0;

    let totalCorrect = 0;
    let totalReviewed = 0;
    for (const res of allPublishedResults) {
      for (const rev of res.reviews) {
        totalReviewed += 1;
        if (rev.isCorrect) totalCorrect += 1;
      }
    }

    const totalObtainedMarks = gradedRows.reduce((s, r) => s + r.obtainedMarks, 0);
    const totalMaxMarks = gradedRows.reduce((s, r) => s + r.totalMarks, 0);
    const accuracyRate =
      totalReviewed > 0
        ? (totalCorrect / totalReviewed) * 100
        : totalMaxMarks > 0
        ? (totalObtainedMarks / totalMaxMarks) * 100
        : 0;

    const passedCount = gradedRows.filter((r) => r.passed).length;
    const passRate = gradedRows.length > 0 ? (passedCount / gradedRows.length) * 100 : 0;
    const highestScore =
      gradedRows.length > 0 ? Math.max(...gradedRows.map((r) => r.percentage)) : 0;

    return {
      examsCompleted,
      avgScore,
      accuracyRate,
      passRate,
      highestScore,
      totalCorrect,
      totalReviewed,
      totalObtainedMarks,
      totalMaxMarks,
    };
  }, [completedRows, allPublishedResults]);

  const latestPublished = allPublishedResults[0] ?? null;

  return (
    <>
      <main className="flex-1 p-6 lg:p-8 pb-28 max-w-6xl w-full mx-auto flex flex-col gap-7">
        <header className="flex flex-col gap-1">
          <p className="font-label text-xs font-medium text-on-surface-variant">
            {studentProfile.courseDepartment} · {studentProfile.semester}
            {studentProfile.rollNo ? ` · Regd No: ${studentProfile.rollNo}` : ''}
          </p>
          <h1 className="font-headline text-3xl font-bold text-on-surface">
            Welcome back, {firstName}
          </h1>
        </header>

        {needsFullName && (
          <Link
            href="/student/profile"
            className="px-4 py-3 rounded-md border border-primary/30 bg-primary-container/30 text-on-surface flex items-center justify-between gap-4 hover:border-primary transition-colors"
          >
            <div className="min-w-0">
              <p className="font-title text-sm font-semibold">Complete your student profile</p>
              <p className="font-body text-xs text-on-surface-variant">
                Add your full name in Profile so exams and released results display Name (Regd No).
              </p>
            </div>
            <span className="inline-flex items-center gap-1 font-label text-xs font-semibold text-primary shrink-0 whitespace-nowrap">
              <span>Update Profile</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </Link>
        )}

        {/* Published Results Notification (Strictly no upcoming exam notifications) */}
        {studentProfile.notifyExamPublished && latestPublished && (
          <Link
            href="/student/results"
            className="px-4 py-3.5 rounded-md border border-success/30 bg-success-container text-on-success-container flex items-center justify-between gap-4 hover:opacity-95 transition-opacity"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-title text-sm font-semibold truncate">
                  Result Published: {latestPublished.title}
                </p>
                <p className="font-body text-xs opacity-90 tabular-nums">
                  Scored {latestPublished.obtainedMarks}/{latestPublished.totalMarks} (
                  {latestPublished.percentage.toFixed(1)}%) · Published {latestPublished.publishedDate}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 font-label text-xs font-semibold shrink-0 whitespace-nowrap">
              <span>View Results</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </Link>
        )}

        {/* Primary Stats: Accuracy Rate, Average Score, Exams Completed */}
        <section aria-label="Student Performance Stats" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-xs font-medium text-on-surface-variant">
                Accuracy Rate
              </span>
              <Target className="w-4 h-4 text-primary" aria-hidden="true" />
            </div>
            <p className="font-headline text-3xl font-bold text-primary tabular-nums">
              {stats.accuracyRate.toFixed(1)}%
            </p>
            <AnimatedProgressBar
              value={stats.accuracyRate}
              minVisiblePercent={3}
              tone="primary"
              heightClass="h-1.5"
              label="Student accuracy rate"
            />
            <p className="font-body text-xs text-on-surface-variant tabular-nums">
              {stats.totalReviewed > 0
                ? `${stats.totalCorrect} of ${stats.totalReviewed} questions correct`
                : `${stats.totalObtainedMarks} / ${stats.totalMaxMarks} marks earned`}
            </p>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-xs font-medium text-on-surface-variant">
                Average Score
              </span>
              <TrendingUp className="w-4 h-4 text-success" aria-hidden="true" />
            </div>
            <p className="font-headline text-3xl font-bold text-on-surface tabular-nums">
              {stats.avgScore.toFixed(1)}%
            </p>
            <AnimatedProgressBar
              value={stats.avgScore}
              minVisiblePercent={3}
              tone="success"
              heightClass="h-1.5"
              label="Student average score"
            />
            <p className="font-body text-xs text-on-surface-variant tabular-nums">
              Best performance: {stats.highestScore.toFixed(1)}%
            </p>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-xs font-medium text-on-surface-variant">
                Exams Completed
              </span>
              <Award className="w-4 h-4 text-success" aria-hidden="true" />
            </div>
            <p className="font-headline text-3xl font-bold text-success tabular-nums">
              {stats.examsCompleted}
            </p>
            <AnimatedProgressBar
              value={stats.passRate}
              minVisiblePercent={3}
              tone="success"
              heightClass="h-1.5"
              label="Examination pass rate"
            />
            <p className="font-body text-xs text-on-surface-variant tabular-nums">
              Pass rate: {stats.passRate.toFixed(0)}%
            </p>
          </div>
        </section>

        {/* Efficiency Breakdown */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-title text-base font-semibold text-on-surface">
                Score &amp; Efficiency Overview
              </h2>
              <p className="font-body text-xs text-on-surface-variant mt-0.5">
                Performance across completed examinations
              </p>
            </div>
            <Link
              href="/student/results"
              className="font-label text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              All Results
            </Link>
          </div>

          {completedRows.length === 0 ? (
            <p className="text-sm text-on-surface-variant py-6 text-center">
              Complete your first classroom examination to view performance metrics.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {completedRows.map((row) => (
                <Link
                  key={row.id}
                  href={row.href}
                  className="p-4 rounded border border-outline-variant bg-surface hover:border-primary transition-colors flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-title text-sm font-semibold text-on-surface truncate">
                        {row.title}
                      </p>
                      <p className="font-body text-xs text-on-surface-variant">
                        {row.subjectCode} · {row.dateLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {row.resultsPublished ? (
                        <>
                          <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                            {row.obtainedMarks}/{row.totalMarks}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-headline text-base font-bold tabular-nums ${
                              row.passed ? 'text-success' : 'text-error'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            {row.percentage.toFixed(1)}%
                          </span>
                        </>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded bg-surface-container text-on-surface-variant font-label text-xs font-medium">
                          Pending Release
                        </span>
                      )}
                    </div>
                  </div>
                  {row.resultsPublished && (
                    <AnimatedProgressBar
                      value={row.percentage}
                      minVisiblePercent={4}
                      tone={row.passed ? 'primary' : 'error'}
                      heightClass="h-2"
                      label={`${row.title} completion score`}
                    />
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Fixed Floating Bottom CTA */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 lg:left-[calc(50%+8rem)] z-30">
        <Link
          href="/student/scan"
          className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-primary text-on-primary font-label text-sm font-semibold shadow-lg hover:opacity-95 transition-opacity whitespace-nowrap"
        >
          <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Scan Classroom QR to Join</span>
        </Link>
      </div>
    </>
  );
}
