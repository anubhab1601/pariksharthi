'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StudentHistoryRecord } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { parseFlexibleDateMs } from '@/lib/date-sort';

export default function StudentExaminationHistoryPage() {
  const { studentHistory, studentProfile } = usePariksharthi();
  const { authReady, authToken } = useFirebase();
  const [liveHistory, setLiveHistory] = useState<StudentHistoryRecord[]>([]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const loadHistory = async () => {
      const qs = studentProfile.rollNo
        ? `?rollNo=${encodeURIComponent(studentProfile.rollNo)}`
        : '';
      const res = await safeFetchJson<{ history?: StudentHistoryRecord[] }>(
        `/api/student/history${qs}`,
        { cache: 'no-store', credentials: 'include', headers }
      );
      if (active && res.ok && res.data?.history) {
        setLiveHistory(res.data.history);
      }
    };
    void loadHistory();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadHistory();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadHistory();
    }, 60000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [authReady, studentProfile.rollNo, authToken]);

  const combinedHistory = useMemo(() => {
    const byKey = new Map<string, StudentHistoryRecord>();

    for (const item of studentHistory) {
      byKey.set(item.examId || item.id, {
        ...item,
        resultsPublished: item.resultsPublished ?? true,
      });
    }

    for (const liveItem of liveHistory) {
      byKey.set(liveItem.id, liveItem);
    }

    return Array.from(byKey.values()).sort((a, b) => {
      const msA = a.submittedAtMs ?? parseFlexibleDateMs(a.attemptDate, 0);
      const msB = b.submittedAtMs ?? parseFlexibleDateMs(b.attemptDate, 0);
      return msB - msA;
    });
  }, [studentHistory, liveHistory]);

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">Examination History</h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Complete record of all submitted examinations and released scores.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 font-label text-xs text-on-surface-variant">
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sorted by date (newest first)</span>
        </span>
      </header>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        {combinedHistory.length === 0 ? (
          <div className="p-8 text-center text-sm text-on-surface-variant">
            No examinations attempted yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Examination
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Subject
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Attempt Date
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Score
                  </th>
                  <th className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Result Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {combinedHistory.map((item) => {
                  const isPublished = item.resultsPublished !== false;
                  const resultHref =
                    isPublished && item.resultId
                      ? item.id.startsWith('hist-att-')
                        ? '/student/results'
                        : `/student/results/${item.resultId}`
                      : null;

                  return (
                    <tr key={item.id} className="hover:bg-surface-container-low/40 transition-colors">
                      <td className="px-5 py-4 font-body text-sm text-on-surface font-medium">
                        {resultHref ? (
                          <Link href={resultHref} className="hover:text-primary hover:underline">
                            {item.title}
                          </Link>
                        ) : (
                          item.title
                        )}
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-on-surface-variant">
                        {item.subjectCode}
                      </td>
                      <td className="px-4 py-4 font-body text-xs text-on-surface-variant tabular-nums">
                        {item.attemptDate}
                      </td>
                      <td className="px-4 py-4 font-body text-sm text-on-surface text-right tabular-nums">
                        {isPublished ? (
                          `${item.obtainedMarks} / ${item.totalMarks} (${item.percentage.toFixed(0)}%)`
                        ) : (
                          <span className="text-xs text-on-surface-variant">Pending</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {!isPublished ? (
                          <span className="inline-block px-2.5 py-0.5 rounded font-label text-xs font-medium bg-surface-container text-on-surface-variant">
                            Pending Release
                          </span>
                        ) : (
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                              item.passed
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-error-container text-on-error-container'
                            }`}
                          >
                            {item.passed ? 'Pass' : 'Fail'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
