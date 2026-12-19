'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  QrCode,
  Activity,
  BarChart3,
  Clock,
  Sliders,
  AlertTriangle,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { LiveIndicatorBadge, StatusBadge } from '@/components/status-badge';
import { resolveQuestionTimings, formatSecondsCompact } from '@/lib/timing';
import { safeFetchJson } from '@/lib/safe-fetch';
import { PublicClassroomSession } from '@/lib/types';

export default function ExaminationDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const {
    examinations,
    questions,
    teacherProfile,
    duplicateExamination,
    updateExamination,
  } = usePariksharthi();

  const { authUser, authToken } = useFirebase();

  const [publishing, setPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const exam = examinations.find((e) => e.id === params.id) ?? examinations[0];

  const examQuestions = useMemo(() => {
    if (!exam) return [];
    return exam.questionIds
      .map((id) => questions.find((q) => q.id === id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
  }, [exam, questions]);

  const timingAllocation = useMemo(
    () =>
      exam
        ? resolveQuestionTimings(examQuestions, exam.durationMinutes)
        : null,
    [exam, examQuestions]
  );

  if (!exam) {
    return (
      <main className="flex-1 p-8 max-w-6xl w-full mx-auto">
        <p className="text-sm text-on-surface-variant">Examination not found.</p>
      </main>
    );
  }

  const handleDuplicate = () => {
    const copy = duplicateExamination(exam.id);
    if (copy) {
      router.push(`/teacher/examinations/${copy.id}`);
    }
  };

  const handleLaunchClassroomQR = async () => {
    setErrorMsg(null);
    setPublishing(true);
    try {
      const result = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
        '/api/sessions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            exam,
            questions: examQuestions,
            preferredSessionId: exam.activeSessionId,
            teacherName: authUser?.name || teacherProfile.fullName,
            teacherEmail: authUser?.email,
            status: 'Waiting for Students',
          }),
        }
      );
      if (!result.ok || !result.data?.session) {
        throw new Error(result.error || 'Unable to start classroom QR session.');
      }
      updateExamination(exam.id, {
        status: 'Live',
        activeSessionId: result.data.session.id,
      });
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      router.push(`/teacher/examinations/${exam.id}/display`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start classroom QR session.');
      setPublishing(false);
    }
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
      <div>
        <Link
          href="/teacher/examinations"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to My Examinations</span>
        </Link>

        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              {exam.status === 'Live' && <LiveIndicatorBadge label="Live" />}
              {exam.status === 'Scheduled' && <StatusBadge tone="secondary" label="Scheduled" />}
              {exam.status === 'Completed' && <StatusBadge tone="primary" label="Completed" />}
              {exam.status === 'Draft' && <StatusBadge tone="neutral" label="Draft" />}
              <span className="font-label text-xs text-on-surface-variant">
                {exam.subjectCode} · {exam.courseClass}
              </span>
            </div>
            <h1 className="font-headline text-3xl font-bold text-on-surface mt-1.5">
              {exam.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDuplicate}
              className="px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap"
            >
              Duplicate
            </button>
            <Link
              href={`/teacher/examinations/${exam.id}/edit`}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap"
            >
              <Sliders className="w-4 h-4" />
              <span>Edit Settings</span>
            </Link>
            <Link
              href={`/teacher/question-editor?examId=${exam.id}`}
              className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 whitespace-nowrap"
            >
              Edit Questions
            </Link>
          </div>
        </header>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded border border-error/25 bg-error-container text-on-error-container text-sm font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="font-label text-xs text-on-surface-variant">Date &amp; Time</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {exam.dateLabel}, {exam.timeLabel}
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Duration</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {exam.durationMinutes} Minutes
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Total Marks</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {exam.totalMarks} Marks
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Enrolled</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {exam.enrolledCount} Students
              </p>
            </div>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-title text-base font-semibold text-on-surface">
                Questions &amp; Per-Question Timing ({examQuestions.length} Linked)
              </h2>
              <Link
                href={`/teacher/question-editor?examId=${exam.id}`}
                className="text-xs font-medium text-primary hover:underline"
              >
                Open Question Editor
              </Link>
            </div>
            <p className="font-body text-sm text-on-surface-variant">{exam.description}</p>

            {examQuestions.length > 0 && timingAllocation && (
              <div className="border-t border-outline-variant pt-4 flex flex-col gap-2">
                {examQuestions.slice(0, 6).map((q, idx) => {
                  const sec = timingAllocation.perQuestionSeconds[q.id] ?? 60;
                  return (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-3 py-1.5 text-xs border-b border-outline-variant/60 last:border-b-0"
                    >
                      <span className="text-on-surface truncate">
                        <span className="font-semibold">Q{idx + 1}.</span> {q.text}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-on-surface-variant shrink-0 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatSecondsCompact(sec)} ({q.timeLimitSeconds ? 'Custom' : 'Auto'})
                      </span>
                    </div>
                  );
                })}
                {examQuestions.length > 6 && (
                  <p className="text-xs text-on-surface-variant">
                    + {examQuestions.length - 6} more questions
                  </p>
                )}
              </div>
            )}
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Classroom Integrity &amp; Examination Rules
            </h2>
            <ul className="flex flex-col gap-2 font-body text-sm text-on-surface-variant">
              {exam.rules.map((rule) => (
                <li key={rule}>• {rule}</li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Classroom QR Session
            </h2>
            {exam.status === 'Live' && <LiveIndicatorBadge label="Active" />}
          </div>
          <p className="font-body text-xs text-on-surface-variant leading-relaxed">
            Project the dynamic QR display in your classroom. Tokens refresh every 10 seconds to
            prevent remote screenshot sharing.
          </p>
          <div className="p-5 rounded bg-surface border border-outline-variant flex flex-col items-center justify-center gap-2 text-center">
            <QrCode className="w-16 h-16 text-primary" aria-hidden="true" />
            <span className="font-mono text-xs text-on-surface-variant">
              {exam.subjectCode} · 10s Dynamic Token
            </span>
          </div>
          <button
            type="button"
            disabled={publishing}
            onClick={handleLaunchClassroomQR}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95 disabled:opacity-60"
          >
            <QrCode className="w-4 h-4" />
            <span>
              {publishing
                ? 'Preparing Classroom QR...'
                : exam.status === 'Live'
                ? 'Open Live Classroom QR Display'
                : 'Publish & Launch Classroom QR'}
            </span>
          </button>

          <div className="border-t border-outline-variant pt-3 flex flex-col gap-2">
            <Link
              href={`/teacher/examinations/${exam.id}/monitor`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-surface-container-lowest border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <Activity className="w-4 h-4 text-success" />
              <span>Open Live Monitor</span>
            </Link>
            <Link
              href={`/teacher/examinations/${exam.id}/results`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-surface-container-lowest border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <BarChart3 className="w-4 h-4 text-primary" />
              <span>View Results &amp; Publish</span>
            </Link>
          </div>
        </aside>
      </div>
    </main>
  );
}
