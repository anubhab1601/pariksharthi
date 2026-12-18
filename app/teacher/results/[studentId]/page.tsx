'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  XCircle,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { StatusBadge } from '@/components/status-badge';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import { PublicClassroomSession, StudentExamResult } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

interface TeacherResultDetailResponse {
  found?: boolean;
  locked?: boolean;
  resultsPublished?: boolean;
  sessionId?: string;
  examId?: string;
  examTitle?: string;
  subject?: string;
  subjectCode?: string;
  courseClass?: string;
  studentName?: string;
  rollNo?: string;
  result?: StudentExamResult;
  error?: string;
}

function StudentResultReviewForm({
  result,
  onSave,
}: {
  result: StudentExamResult;
  onSave: (
    resultId: string,
    teacherFeedback: string,
    updatedMarks?: Record<string, number>
  ) => Promise<void> | void;
}) {
  const [feedback, setFeedback] = useState(result.teacherFeedback);
  const [marksDraft, setMarksDraft] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    result.questionReviews.forEach((qr) => {
      initial[qr.questionId] = qr.marksAwarded;
    });
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSaveEvaluation = async () => {
    setSaving(true);
    try {
      await onSave(result.id, feedback, marksDraft);
      setSavedNotice('Evaluation and feedback saved.');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {savedNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Score Summary */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="font-label text-xs text-on-surface-variant">Obtained Marks</p>
            <p className="font-headline text-2xl font-bold text-primary tabular-nums mt-1">
              {result.obtainedMarks} / {result.totalMarks}
            </p>
          </div>
          <div>
            <p className="font-label text-xs text-on-surface-variant">Percentage</p>
            <p
              className={`font-headline text-2xl font-bold tabular-nums mt-1 ${
                result.passed ? 'text-success' : 'text-error'
              }`}
            >
              {result.percentage.toFixed(1)}%
            </p>
          </div>
          <div>
            <p className="font-label text-xs text-on-surface-variant">Submission Time</p>
            <p className="font-title text-sm font-semibold text-on-surface tabular-nums mt-1">
              {result.submissionTime}
            </p>
          </div>
          <div>
            <p className="font-label text-xs text-on-surface-variant">Receipt ID</p>
            <p className="font-mono text-sm font-medium text-on-surface mt-1">
              {result.receiptId}
            </p>
          </div>
        </div>

        <AnimatedProgressBar
          value={result.percentage}
          minVisiblePercent={3}
          tone={result.passed ? 'success' : 'error'}
          heightClass="h-2"
          label="Student result score percentage"
        />
      </section>

      {/* Question-Wise Student Response Breakdown (mirrors Student Results view) */}
      <section className="flex flex-col gap-4" aria-label="Question-by-Question Student Responses">
        {result.questionReviews.map((qr) => {
          const isManual = qr.type === 'Descriptive' || qr.type === 'Short Answer';
          const isCorrect = qr.isCorrect === true;

          return (
            <article
              key={qr.questionId}
              className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 sm:p-6 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-title text-sm font-semibold text-on-surface">
                    Question {qr.questionNumber}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label text-xs font-medium">
                    {qr.type}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {isManual ? (
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                      <span>Marks:</span>
                      <input
                        type="number"
                        min={0}
                        max={qr.maxMarks}
                        value={marksDraft[qr.questionId] ?? qr.marksAwarded}
                        onChange={(e) =>
                          setMarksDraft((prev) => ({
                            ...prev,
                            [qr.questionId]: Math.min(
                              qr.maxMarks,
                              Math.max(0, Number(e.target.value) || 0)
                            ),
                          }))
                        }
                        className="w-16 px-2 py-1 rounded border border-outline-variant text-xs tabular-nums text-on-surface"
                      />
                      <span className="tabular-nums">/ {qr.maxMarks}</span>
                    </label>
                  ) : (
                    <span
                      className={`px-2.5 py-0.5 rounded font-label text-xs font-medium tabular-nums ${
                        isCorrect
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-error-container text-on-error-container'
                      }`}
                    >
                      {qr.marksAwarded} / {qr.maxMarks} Marks
                    </span>
                  )}
                </div>
              </div>

              <p className="font-body text-sm text-on-surface leading-relaxed">{qr.prompt}</p>

              {isManual ? (
                <div className="flex flex-col gap-1.5 bg-surface p-3.5 rounded border border-outline-variant">
                  <p className="font-body text-xs text-on-surface">
                    <span className="font-semibold">Student Answer:</span> {qr.studentAnswer}
                  </p>
                  {qr.correctAnswer && qr.correctAnswer !== '—' && (
                    <p className="font-body text-xs text-success font-medium">
                      Correct / Expected Answer: {qr.correctAnswer}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      isCorrect ? 'text-success' : 'text-error'
                    }`}
                  >
                    {isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>Student Answer: {qr.studentAnswer}</span>
                  </span>

                  {qr.correctAnswer && qr.correctAnswer !== '—' && (
                    <span className="text-on-surface-variant">
                      Correct Answer:{' '}
                      <strong className="text-on-surface font-semibold">
                        {qr.correctAnswer}
                      </strong>
                    </span>
                  )}
                </div>
              )}

              {qr.explanation && (
                <p className="font-body text-xs text-on-surface-variant bg-surface p-3 rounded border border-outline-variant leading-relaxed">
                  Explanation: {qr.explanation}
                </p>
              )}
            </article>
          );
        })}
      </section>

      {/* Teacher Feedback */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-title text-sm font-semibold text-on-surface">
            Teacher Feedback
          </span>
          <textarea
            rows={2}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </label>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveEvaluation()}
            className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Evaluation'}
          </button>
        </div>
      </section>
    </>
  );
}

function IndividualStudentResultContent() {
  const params = useParams<{ studentId: string }>();
  const searchParams = useSearchParams();
  const examIdParam = searchParams.get('examId') ?? '';
  const sessionIdParam = searchParams.get('sessionId') ?? '';

  const { examinations, results, updateStudentResult, togglePublishResults } = usePariksharthi();
  const { authToken } = useFirebase();

  const [serverDetail, setServerDetail] = useState<TeacherResultDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [releasing, setReleasing] = useState<boolean>(false);

  const fetchResultDetail = useCallback(async () => {
    const qs = new URLSearchParams();
    if (examIdParam) qs.set('examId', examIdParam);
    if (sessionIdParam) qs.set('sessionId', sessionIdParam);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';

    const res = await safeFetchJson<TeacherResultDetailResponse>(
      `/api/teacher/results/${encodeURIComponent(params.studentId)}${queryStr}`,
      {
        cache: 'no-store',
        credentials: 'include',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      }
    );
    if (res.ok && res.data) {
      return res.data;
    }
    return { found: false } as TeacherResultDetailResponse;
  }, [params.studentId, examIdParam, sessionIdParam, authToken]);

  const loadResult = useCallback(async () => {
    setLoading(true);
    try {
      const detail = await fetchResultDetail();
      setServerDetail(detail);
    } finally {
      setLoading(false);
    }
  }, [fetchResultDetail]);

  useEffect(() => {
    let active = true;
    void fetchResultDetail().then((detail) => {
      if (!active) return;
      setServerDetail(detail);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [fetchResultDetail]);

  // Fallback to local store record if server record is absent
  const localResult =
    results.find(
      (r) =>
        (r.id === params.studentId || r.studentId === params.studentId) &&
        (!examIdParam || r.examId === examIdParam)
    ) ?? null;

  const localExam = localResult
    ? examinations.find((e) => e.id === localResult.examId)
    : examinations.find((e) => e.id === examIdParam);

  const isServerLocked = Boolean(serverDetail?.found && serverDetail.locked);
  const isLocalLocked = Boolean(!serverDetail?.found && localResult && localExam && !localExam.resultsPublished);
  const isLocked = isServerLocked || isLocalLocked;

  const activeResult: StudentExamResult | null = serverDetail?.found
    ? serverDetail.result ?? null
    : localResult;

  const backExamId =
    serverDetail?.examId || activeResult?.examId || examIdParam || '';
  const backHref = backExamId
    ? `/teacher/results?examId=${encodeURIComponent(backExamId)}`
    : '/teacher/results';

  const handleReleaseNow = async () => {
    if (releasing) return;
    setReleasing(true);
    try {
      const targetExamId = serverDetail?.examId || localExam?.id || examIdParam;
      const targetSessionId = serverDetail?.sessionId || sessionIdParam;

      if (targetExamId) {
        togglePublishResults(targetExamId);
      }
      if (targetSessionId) {
        await safeFetchJson<{ session?: PublicClassroomSession }>(
          `/api/sessions/${targetSessionId}`,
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
      }
      await loadResult();
    } finally {
      setReleasing(false);
    }
  };

  const handleSaveEvaluation = async (
    resultId: string,
    teacherFeedback: string,
    updatedMarks?: Record<string, number>
  ) => {
    updateStudentResult(resultId, teacherFeedback, updatedMarks);
    if (serverDetail?.found) {
      const res = await safeFetchJson<{ result?: StudentExamResult }>(
        `/api/teacher/results/${encodeURIComponent(resultId)}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            examId: serverDetail.examId || examIdParam,
            sessionId: serverDetail.sessionId || sessionIdParam,
            teacherFeedback,
            updatedMarks,
          }),
        }
      );
      if (res.ok && res.data?.result) {
        setServerDetail((prev) =>
          prev ? { ...prev, result: res.data!.result } : prev
        );
      }
    }
  };

  if (loading) {
    return (
      <main className="flex-1 p-8 max-w-5xl w-full mx-auto flex items-center justify-center min-h-[50vh]">
        <div className="flex items-center gap-2.5 text-sm text-on-surface-variant">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <span>Loading student examination result...</span>
        </div>
      </main>
    );
  }

  if (isLocked) {
    const candidateName =
      serverDetail?.studentName || localResult?.studentName || 'Student';
    const candidateRoll = serverDetail?.rollNo || localResult?.rollNo || '';
    const lockedExamTitle =
      serverDetail?.examTitle || localExam?.title || 'Examination';

    return (
      <main className="flex-1 p-6 lg:p-8 max-w-5xl w-full mx-auto">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-6"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Results &amp; Analytics</span>
        </Link>

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="locked-result-dialog-title"
          className="max-w-lg mx-auto bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-6 sm:p-7 flex flex-col gap-4"
        >
          <div className="flex items-center gap-2.5 text-warning">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <h1
              id="locked-result-dialog-title"
              className="font-headline text-xl font-bold text-on-surface"
            >
              Results Not Released
            </h1>
          </div>

          <div className="p-3.5 rounded border border-warning/30 bg-warning-container text-on-warning-container text-sm font-medium flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>Release the result to view the result of the student</span>
          </div>

          <p className="font-body text-xs text-on-surface-variant leading-relaxed">
            Examination: <strong className="text-on-surface">{lockedExamTitle}</strong>
            <br />
            Candidate:{' '}
            <strong className="text-on-surface">
              {resolveCandidateDisplay(candidateName, candidateRoll).formatted}
            </strong>
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-outline-variant">
            <Link
              href={backHref}
              className="px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              Back to Results
            </Link>
            <button
              type="button"
              disabled={releasing}
              onClick={() => void handleReleaseNow()}
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 disabled:opacity-50"
            >
              {releasing ? 'Releasing...' : 'Release Results'}
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!activeResult) {
    return (
      <main className="flex-1 p-8 max-w-5xl w-full mx-auto flex flex-col gap-4">
        <Link
          href="/teacher/results"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Results &amp; Analytics</span>
        </Link>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 text-center flex flex-col items-center gap-3">
          <p className="font-title text-base font-semibold text-on-surface">
            Student submission not available
          </p>
          <p className="font-body text-xs text-on-surface-variant max-w-md">
            This attempt could not be found in the current examination records. Return to Results
            &amp; Analytics and choose an examination to view student submissions.
          </p>
          <Link
            href="/teacher/results"
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium"
          >
            Go to Results &amp; Analytics
          </Link>
        </div>
      </main>
    );
  }

  const displayExamTitle =
    activeResult.examTitle ||
    serverDetail?.examTitle ||
    localExam?.title ||
    'Classroom Examination';
  const displaySubject =
    activeResult.subject ||
    serverDetail?.subject ||
    localExam?.subject ||
    activeResult.subjectCode ||
    '';

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
      <div>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Results &amp; Analytics</span>
        </Link>

        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-label text-xs text-on-surface-variant">
              {displayExamTitle}
              {displaySubject ? ` · ${displaySubject}` : ''}
            </p>
            <h1 className="font-headline text-3xl font-bold text-on-surface mt-1">
              {(() => {
                const cand = resolveCandidateDisplay(activeResult.studentName, activeResult.rollNo);
                return cand.regNo ? `${cand.displayName} · ${cand.regNo}` : cand.displayName;
              })()}
            </h1>
          </div>
          <StatusBadge
            tone={activeResult.passed ? 'success' : 'error'}
            label={activeResult.passed ? 'Evaluated · Pass' : 'Evaluated · Fail'}
          />
        </header>
      </div>

      <StudentResultReviewForm
        key={`${activeResult.id}-${activeResult.obtainedMarks}-${activeResult.teacherFeedback}`}
        result={activeResult}
        onSave={handleSaveEvaluation}
      />
    </main>
  );
}

export default function IndividualStudentResultPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 p-8 max-w-5xl w-full mx-auto flex items-center justify-center min-h-[40vh]">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </main>
      }
    >
      <IndividualStudentResultContent />
    </Suspense>
  );
}
