'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { resolveQuestionTimings, formatSecondsCompact } from '@/lib/timing';

export default function EditExaminationPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { examinations, questions, updateExamination, updateQuestion } = usePariksharthi();

  const exam =
    examinations.find((e) => e.id === params.id) ??
    examinations.find((e) => e.id === 'exam-cs301') ??
    examinations[0];

  const [title, setTitle] = useState(exam?.title ?? '');
  const [durationMinutes, setDurationMinutes] = useState(exam?.durationMinutes ?? 30);
  const [totalMarks, setTotalMarks] = useState(exam?.totalMarks ?? 50);
  const [passingMarks, setPassingMarks] = useState(exam?.passingMarks ?? 20);
  const [randomizeQuestions, setRandomizeQuestions] = useState(
    exam?.randomizeQuestions ?? true
  );
  const [randomizeOptions, setRandomizeOptions] = useState(exam?.randomizeOptions ?? true);
  const [oneQuestionAtATime, setOneQuestionAtATime] = useState(
    exam?.oneQuestionAtATime ?? true
  );
  const [disableBackwardNavigation, setDisableBackwardNavigation] = useState(
    exam?.disableBackwardNavigation ?? true
  );
  const [autoAdvanceOnQuestionTimeout, setAutoAdvanceOnQuestionTimeout] = useState(
    exam?.autoAdvanceOnQuestionTimeout ?? true
  );
  const [negativeMarking, setNegativeMarking] = useState(exam?.negativeMarking ?? false);
  const [negativeMarksValue, setNegativeMarksValue] = useState(
    exam?.negativeMarksValue ?? 0.25
  );
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const examQuestions = useMemo(() => {
    if (!exam) return [];
    return exam.questionIds
      .map((qId) => questions.find((q) => q.id === qId))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
  }, [exam, questions]);

  const timingAllocation = useMemo(
    () => resolveQuestionTimings(examQuestions, durationMinutes),
    [examQuestions, durationMinutes]
  );

  if (!exam) {
    return (
      <main className="flex-1 p-8 max-w-4xl w-full mx-auto">
        <p className="text-sm text-on-surface-variant">Examination not found.</p>
      </main>
    );
  }

  const isLocked = exam.status === 'Live';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isLocked) {
      setErrorMsg('Live examinations cannot be structurally modified while a session is active.');
      return;
    }
    if (!timingAllocation.valid) {
      setErrorMsg(timingAllocation.error ?? 'Check question timing allocations.');
      return;
    }
    updateExamination(exam.id, {
      title: title.trim() || exam.title,
      durationMinutes,
      totalMarks,
      passingMarks,
      randomizeQuestions,
      randomizeOptions,
      oneQuestionAtATime,
      disableBackwardNavigation,
      autoAdvanceOnQuestionTimeout,
      negativeMarking,
      negativeMarksValue: negativeMarking ? negativeMarksValue : 0,
    });
    setSavedMsg('Examination configuration updated.');
    window.setTimeout(() => {
      router.push(`/teacher/examinations/${exam.id}`);
    }, 600);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <div>
        <Link
          href={`/teacher/examinations/${exam.id}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Examination Details</span>
        </Link>
        <h1 className="font-headline text-3xl font-bold text-on-surface">
          Edit Examination &amp; Timing Rules
        </h1>
      </div>

      {isLocked && (
        <div className="px-4 py-3 rounded border border-warning/30 bg-warning-container text-on-warning-container text-sm font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            This examination has an active Live session. Structural edits and timing overrides are
            locked until the classroom session is closed.
          </span>
        </div>
      )}

      {savedMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded border border-error/25 bg-error-container text-on-error-container text-sm font-medium"
        >
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="md:col-span-2 flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              Examination Title
            </span>
            <input
              type="text"
              disabled={isLocked}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm disabled:opacity-60"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              Duration (Minutes)
            </span>
            <input
              type="number"
              min={1}
              disabled={isLocked}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm tabular-nums disabled:opacity-60"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Total Marks</span>
              <input
                type="number"
                disabled={isLocked}
                value={totalMarks}
                onChange={(e) => setTotalMarks(Number(e.target.value) || 1)}
                className="w-full px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm tabular-nums disabled:opacity-60"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Passing</span>
              <input
                type="number"
                disabled={isLocked}
                value={passingMarks}
                onChange={(e) => setPassingMarks(Number(e.target.value) || 0)}
                className="w-full px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm tabular-nums disabled:opacity-60"
              />
            </label>
          </div>
        </div>

        <div className="border-t border-outline-variant pt-4 flex flex-col gap-3">
          <h2 className="font-title text-sm font-semibold text-on-surface">
            Classroom Delivery &amp; Randomization
          </h2>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>One question at a time</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={oneQuestionAtATime}
              onChange={(e) => setOneQuestionAtATime(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Strict one-way navigation (disable returning to completed questions)</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={disableBackwardNavigation}
              onChange={(e) => setDisableBackwardNavigation(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Auto-advance on individual question timeout</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={autoAdvanceOnQuestionTimeout}
              onChange={(e) => setAutoAdvanceOnQuestionTimeout(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Shuffle question order per student</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={randomizeQuestions}
              onChange={(e) => setRandomizeQuestions(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Shuffle MCQ options per student</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={randomizeOptions}
              onChange={(e) => setRandomizeOptions(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Enable negative marking</span>
            <input
              type="checkbox"
              disabled={isLocked}
              checked={negativeMarking}
              onChange={(e) => setNegativeMarking(e.target.checked)}
            />
          </label>
          {negativeMarking && (
            <label className="flex items-center gap-3 text-xs">
              <span className="text-on-surface-variant">Penalty per wrong answer:</span>
              <input
                type="number"
                step="0.25"
                disabled={isLocked}
                value={negativeMarksValue}
                onChange={(e) => setNegativeMarksValue(Number(e.target.value) || 0)}
                className="w-24 px-2.5 py-1.5 rounded border border-outline-variant tabular-nums"
              />
            </label>
          )}
        </div>

        {/* Per-Question Timing Table */}
        <div className="border-t border-outline-variant pt-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-title text-sm font-semibold text-on-surface flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary" />
              <span>Question-Level Timing Allocation</span>
            </h2>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {formatSecondsCompact(timingAllocation.allocatedSumSeconds)} /{' '}
              {formatSecondsCompact(timingAllocation.totalExamSeconds)}
            </span>
          </div>

          {!timingAllocation.valid && (
            <p className="text-xs text-error font-medium">{timingAllocation.error}</p>
          )}

          <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
            {examQuestions.map((q, idx) => {
              const sec = timingAllocation.perQuestionSeconds[q.id];
              return (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-3 p-3 rounded border border-outline-variant bg-surface"
                >
                  <p className="text-xs text-on-surface truncate">
                    <span className="font-semibold">Q{idx + 1}.</span> {q.text}
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={0}
                      disabled={isLocked}
                      placeholder={sec ? String(sec) : 'Auto'}
                      value={q.timeLimitSeconds ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const val = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                        updateQuestion(q.id, {
                          timeLimitSeconds: val && val > 0 ? val : undefined,
                        });
                      }}
                      className="w-20 px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-xs tabular-nums disabled:opacity-60"
                    />
                    <span className="font-mono text-[11px] text-on-surface-variant w-16 text-right tabular-nums">
                      {q.timeLimitSeconds ? `${q.timeLimitSeconds}s` : `${sec ?? 0}s auto`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-outline-variant flex items-center justify-end gap-3">
          <Link
            href={`/teacher/examinations/${exam.id}`}
            className="px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isLocked}
            className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-45"
          >
            Save Settings
          </button>
        </div>
      </form>
    </main>
  );
}
