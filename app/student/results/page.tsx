'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCircle2, ChevronDown, ChevronUp, XCircle } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StudentPublishedResultItem } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { parseFlexibleDateMs } from '@/lib/date-sort';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';

export default function StudentResultsPage() {
  const { studentPublishedResults, studentProfile } = usePariksharthi();
  const { authReady, authToken } = useFirebase();
  const [liveResults, setLiveResults] = useState<StudentPublishedResultItem[]>([]);
  const [expandedLiveId, setExpandedLiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const loadReleased = async () => {
      const qs = studentProfile.rollNo
        ? `?rollNo=${encodeURIComponent(studentProfile.rollNo)}`
        : '';
      const res = await safeFetchJson<{ results?: StudentPublishedResultItem[] }>(
        `/api/student/results${qs}`,
        { cache: 'no-store', credentials: 'include', headers }
      );
      if (active && res.ok && res.data?.results) {
        setLiveResults(res.data.results);
      }
    };
    void loadReleased();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadReleased();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadReleased();
    }, 60000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [authReady, studentProfile.rollNo, authToken]);

  const combinedResults = useMemo(() => {
    const existingIds = new Set(liveResults.map((r) => r.id));
    return [
      ...liveResults.map((r) => ({ ...r, isLiveServerResult: true })),
      ...studentPublishedResults
        .filter((r) => !existingIds.has(r.id))
        .map((r) => ({ ...r, isLiveServerResult: false })),
    ].sort((a, b) => {
      const msA = a.publishedAtMs ?? parseFlexibleDateMs(a.publishedDate, 0);
      const msB = b.publishedAtMs ?? parseFlexibleDateMs(b.publishedDate, 0);
      return msB - msA;
    });
  }, [liveResults, studentPublishedResults]);

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface">Results</h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Published scores and answer reviews for completed examinations.
        </p>
      </header>

      {studentProfile.notifyExamPublished && liveResults.length > 0 && (
        <div
          role="status"
          className="px-4 py-3 rounded-md border border-success/30 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2.5"
        >
          <Bell className="w-4 h-4 shrink-0" />
          <span>
            {liveResults.length} newly published examination result
            {liveResults.length === 1 ? '' : 's'} available.
          </span>
        </div>
      )}

      <section className="flex flex-col gap-4">
        {combinedResults.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 text-center text-sm text-on-surface-variant">
            No results have been published yet.
          </div>
        ) : (
          combinedResults.map((res) => {
            const expanded = expandedLiveId === res.id;
            return (
              <article
                key={res.id}
                className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                          res.passed
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {res.passed ? 'Pass' : 'Fail'}
                      </span>
                      {res.isLiveServerResult && (
                        <span className="font-label text-xs font-medium text-primary">
                          Newly Released
                        </span>
                      )}
                    </div>
                    <h2 className="font-title text-lg font-semibold text-on-surface mt-2">
                      {res.title}
                    </h2>
                    <p className="font-body text-xs text-on-surface-variant mt-0.5">
                      Published {res.publishedDate} · {res.subjectCode}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-headline text-3xl font-bold text-primary tabular-nums">
                      {res.obtainedMarks} / {res.totalMarks}
                    </p>
                    <p
                      className={`font-label text-xs font-medium tabular-nums mt-0.5 ${
                        res.passed ? 'text-success' : 'text-error'
                      }`}
                    >
                      {res.percentage.toFixed(1)}%
                    </p>
                  </div>
                </div>

                <AnimatedProgressBar
                  value={res.percentage}
                  minVisiblePercent={3}
                  tone={res.passed ? 'success' : 'error'}
                  heightClass="h-2"
                  label={`${res.title} score completion`}
                />

                <p className="font-body text-xs text-on-surface-variant bg-surface p-3.5 rounded border border-outline-variant leading-relaxed">
                  <span className="font-semibold text-on-surface">Feedback:</span>{' '}
                  {res.teacherFeedback}
                </p>

                <div className="flex justify-end">
                  {res.isLiveServerResult ? (
                    <button
                      type="button"
                      onClick={() => setExpandedLiveId(expanded ? null : res.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
                    >
                      <span>{expanded ? 'Hide Answer Review' : 'Review Answers'}</span>
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : (
                    <Link
                      href={`/student/results/${res.id}`}
                      className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95"
                    >
                      Review Answers
                    </Link>
                  )}
                </div>

                {res.isLiveServerResult && expanded && res.reviews.length > 0 && (
                  <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
                    {res.reviews.map((rev) => (
                      <div
                        key={rev.questionId}
                        className="p-3.5 rounded border border-outline-variant bg-surface flex flex-col gap-1.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-body text-sm font-medium text-on-surface">
                            Q{rev.questionNumber}. {rev.prompt}
                          </p>
                          <span className="font-mono text-xs tabular-nums shrink-0 text-on-surface-variant">
                            {rev.marksAwarded}/{rev.maxMarks}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              rev.isCorrect ? 'text-success' : 'text-error'
                            }`}
                          >
                            {rev.isCorrect ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5" />
                            )}
                            <span>Your answer: {rev.studentAnswer}</span>
                          </span>
                          {!rev.isCorrect && (
                            <span className="text-on-surface-variant">
                              Correct: <strong className="text-on-surface">{rev.correctAnswer}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </main>
  );
}
