'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Lock, QrCode, X } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StatusBadge } from '@/components/status-badge';
import { PublicClassroomSession, StudentExamResult } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

export default function ExamResultsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const {
    examinations,
    results: seedResults,
    togglePublishResults,
    setAutoReleaseResults,
  } = usePariksharthi();
  const { authToken } = useFirebase();

  const exam = examinations.find((e) => e.id === params.id);
  const targetExamId = exam?.id ?? params.id;

  const [session, setSession] = useState<PublicClassroomSession | null>(null);
  const [liveResults, setLiveResults] = useState<StudentExamResult[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [releaseGateStudent, setReleaseGateStudent] = useState<{
    resultId: string;
    examId: string;
    studentName: string;
    rollNo: string;
  } | null>(null);
  const [releasingFromGate, setReleasingFromGate] = useState<boolean>(false);

  useEffect(() => {
    if (!targetExamId) return;
    let active = true;
    const authHeaders: HeadersInit = authToken
      ? { Authorization: `Bearer ${authToken}` }
      : {};
    const loadSessionResults = async () => {
      let targetSessionId = exam?.activeSessionId;

      if (!targetSessionId) {
        const listRes = await safeFetchJson<{ sessions?: PublicClassroomSession[] }>(
          '/api/sessions',
          { cache: 'no-store', credentials: 'include', headers: authHeaders }
        );
        if (listRes.ok) {
          targetSessionId = listRes.data?.sessions?.find((s) => s.examId === targetExamId)?.id;
        }
      }
      if (!targetSessionId || !active) return;

      const detRes = await safeFetchJson<{
        session?: PublicClassroomSession;
        results?: StudentExamResult[];
      }>(`/api/sessions/${targetSessionId}`, {
        cache: 'no-store',
        credentials: 'include',
        headers: authHeaders,
      });

      if (detRes.ok && active && detRes.data) {
        setSession(detRes.data.session ?? null);
        setLiveResults(detRes.data.results ?? []);
      }
    };

    void loadSessionResults();
    if (session?.status === 'Closed' && session.resultsPublished) {
      return () => {
        active = false;
      };
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadSessionResults();
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [exam?.activeSessionId, targetExamId, authToken, session?.status, session?.resultsPublished]);

  const examResults = useMemo(() => {
    if (liveResults.length > 0) return liveResults;
    return seedResults.filter((r) => r.examId === targetExamId);
  }, [liveResults, seedResults, targetExamId]);

  const stats = useMemo(() => {
    if (examResults.length === 0) {
      return { avg: 0, highest: 0, lowest: 0, passRate: 0 };
    }
    const scores = examResults.map((r) => r.obtainedMarks);
    const total = scores.reduce((a, b) => a + b, 0);
    const avg = Number((total / examResults.length).toFixed(1));
    const highest = Math.max(...scores);
    const lowest = Math.min(...scores);
    const passedCount = examResults.filter((r) => r.passed).length;
    const passRate = Number(((passedCount / examResults.length) * 100).toFixed(1));
    return { avg, highest, lowest, passRate };
  }, [examResults]);

  const isPublished = session?.resultsPublished ?? exam?.resultsPublished ?? false;
  const autoReleaseEnabled =
    session?.autoReleaseResultsOnEnd ?? exam?.autoReleaseResultsOnEnd ?? false;

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const handleReleaseToggle = async () => {
    if (!targetExamId && !session?.id) return;
    const nextPublished = !isPublished;
    if (exam) {
      togglePublishResults(exam.id);
    }
    if (session?.id) {
      const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
        `/api/sessions/${session.id}`,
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
        setSession(res.data.session);
      }
    }
    showTempNotice(
      nextPublished
        ? 'Results released to students.'
        : 'Results hidden from Student Portal.'
    );
  };

  const handleViewStudentResult = (r: StudentExamResult) => {
    if (!isPublished) {
      setReleaseGateStudent({
        resultId: r.id || r.studentId,
        examId: r.examId || targetExamId || '',
        studentName: r.studentName,
        rollNo: r.rollNo,
      });
      return;
    }
    const qs = new URLSearchParams();
    qs.set('examId', r.examId || targetExamId || '');
    if (session?.id) {
      qs.set('sessionId', session.id);
    }
    router.push(`/teacher/results/${encodeURIComponent(r.id || r.studentId)}?${qs.toString()}`);
  };

  const handleReleaseAndOpenStudent = async () => {
    if ((!targetExamId && !session?.id) || !releaseGateStudent || releasingFromGate) return;
    setReleasingFromGate(true);
    try {
      if (!isPublished) {
        if (exam) {
          togglePublishResults(exam.id);
        }
        if (session?.id) {
          const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
            `/api/sessions/${session.id}`,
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
            setSession(res.data.session);
          }
        }
      }
      const target = releaseGateStudent;
      setReleaseGateStudent(null);
      const qs = new URLSearchParams();
      qs.set('examId', target.examId);
      if (session?.id) {
        qs.set('sessionId', session.id);
      }
      router.push(`/teacher/results/${encodeURIComponent(target.resultId)}?${qs.toString()}`);
    } finally {
      setReleasingFromGate(false);
    }
  };

  const handleAutoReleaseChange = async (checked: boolean) => {
    if (!targetExamId && !session?.id) return;
    if (exam) {
      setAutoReleaseResults(exam.id, checked);
    }
    if (session?.id) {
      const res = await safeFetchJson<{ session?: PublicClassroomSession }>(
        `/api/sessions/${session.id}`,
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
        setSession(res.data.session);
      }
    }
    showTempNotice(
      checked
        ? 'Auto-release enabled: students receive results automatically when exam duration ends.'
        : 'Auto-release turned off. Use Release Results manually when ready.'
    );
  };

  const handleExportCsv = () => {
    const header = ['Student', 'Roll Number', 'Score', 'Total', 'Percentage', 'Status', 'Receipt ID'];
    const rows = examResults.map((r) => {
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
    a.download = `${exam?.slug ?? 'exam'}_results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <div>
        <Link
          href={`/teacher/examinations/${targetExamId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Examination</span>
        </Link>

        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="font-label text-xs text-on-surface-variant">
              {exam?.subject ?? session?.subject ?? 'Examination'} ·{' '}
              {exam?.courseClass ?? session?.courseClass ?? ''}
            </p>
            <h1 className="font-headline text-3xl font-bold text-on-surface mt-1">
              {exam?.title ?? session?.examTitle ?? 'Examination Results'}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/teacher/examinations/${targetExamId}/display`}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <QrCode className="w-4 h-4" />
              <span>QR Display</span>
            </Link>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleReleaseToggle}
              className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              {isPublished ? 'Results Released (Hide)' : 'Release Results'}
            </button>
          </div>
        </header>
      </div>

      {/* Result Release Controls Bar */}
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

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Submissions</p>
          <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-1">
            {examResults.length}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Average Score</p>
          <p className="font-headline text-2xl font-bold text-primary tabular-nums mt-1">
            {stats.avg} / {exam?.totalMarks ?? session?.totalMarks ?? 50}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Highest / Lowest</p>
          <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-1">
            {stats.highest} / {stats.lowest}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs text-on-surface-variant">Pass Rate</p>
          <p className="font-headline text-2xl font-bold text-success tabular-nums mt-1">
            {stats.passRate}%
          </p>
        </div>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
          <h2 className="font-title text-base font-semibold text-on-surface">
            Student Results
          </h2>
        </div>
        {examResults.length === 0 ? (
          <div className="p-8 text-center text-sm text-on-surface-variant">
            No submitted attempts yet.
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
                    Roll No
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
                  <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                    Receipt
                  </th>
                  <th className="px-5 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {examResults.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-container-low/50">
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
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-on-surface-variant">
                      {r.receiptId}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleViewStudentResult(r)}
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
          aria-labelledby="exam-release-required-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/50"
        >
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md shadow-xl p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-warning">
                <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2
                  id="exam-release-required-title"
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
                {resolveCandidateDisplay(releaseGateStudent.studentName, releaseGateStudent.rollNo).formatted}
              </strong>
              . Release results to view detailed student answers and explanations.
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
