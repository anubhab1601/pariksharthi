'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { STUDENT_EXAM_QUESTIONS } from '@/lib/seed-data';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { CaptchaCanvas, generateCaptchaCode } from '@/components/exam-captcha-modal';

const STORAGE_EXAM_KEY = 'pariksharthi_student_exam_cs301_v1';

interface StoredExamProgress {
  answers: Record<string, number[]>;
  markedIds: string[];
}

const DEFAULT_CONFIRM_SNAPSHOT: StoredExamProgress = {
  answers: Object.fromEntries(
    Array.from({ length: 26 }, (_, i) => [`exam-q-${i + 1}`, [0]])
  ),
  markedIds: ['exam-q-3', 'exam-q-12'],
};

let cachedRawProgress: string | null = null;
let cachedParsedProgress: StoredExamProgress = DEFAULT_CONFIRM_SNAPSHOT;

function getProgressSnapshot(): StoredExamProgress {
  if (typeof window === 'undefined') return DEFAULT_CONFIRM_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(STORAGE_EXAM_KEY);
    if (!raw) return DEFAULT_CONFIRM_SNAPSHOT;
    if (raw === cachedRawProgress) return cachedParsedProgress;
    const parsed = JSON.parse(raw) as Partial<StoredExamProgress>;
    const normalized: StoredExamProgress = {
      answers: parsed.answers ?? DEFAULT_CONFIRM_SNAPSHOT.answers,
      markedIds: parsed.markedIds ?? DEFAULT_CONFIRM_SNAPSHOT.markedIds,
    };
    cachedRawProgress = raw;
    cachedParsedProgress = normalized;
    return normalized;
  } catch {
    return DEFAULT_CONFIRM_SNAPSHOT;
  }
}

function getServerProgressSnapshot(): StoredExamProgress {
  return DEFAULT_CONFIRM_SNAPSHOT;
}

const emptySubscribe = () => () => {};

export default function SubmitConfirmationPage() {
  const router = useRouter();
  const { studentProfile, recordExamSubmission } = usePariksharthi();
  const progress = useSyncExternalStore(
    emptySubscribe,
    getProgressSnapshot,
    getServerProgressSnapshot
  );

  const [captchaCode, setCaptchaCode] = useState<string>(() => generateCaptchaCode());
  const [captchaInput, setCaptchaInput] = useState('');
  const [captchaError, setCaptchaError] = useState<string | null>(null);

  const summary = useMemo(() => {
    let answered = 0;
    let marked = 0;
    let unanswered = 0;
    let score = 0;
    let totalMarks = 0;

    STUDENT_EXAM_QUESTIONS.forEach((q) => {
      totalMarks += q.marks;
      const selected = progress.answers[q.id] ?? [];
      const hasAnswer = selected.length > 0;
      const isMarked = progress.markedIds.includes(q.id);

      if (isMarked) marked += 1;
      else if (hasAnswer) answered += 1;
      else unanswered += 1;

      const correct = q.correctIndices ?? [];
      if (selected.length === correct.length && selected.every((v) => correct.includes(v))) {
        score += q.marks;
      }
    });

    const totalAnswered = STUDENT_EXAM_QUESTIONS.filter(
      (q) => (progress.answers[q.id]?.length ?? 0) > 0
    ).length;

    return { answered, unanswered, marked, totalAnswered, score, totalMarks };
  }, [progress]);

  const handleConfirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = captchaInput.trim().toUpperCase();
    if (!cleaned) {
      setCaptchaError('Enter the security captcha code below before submitting early.');
      return;
    }
    if (cleaned !== captchaCode) {
      setCaptchaError('Captcha mismatch. Please enter the newly generated code.');
      setCaptchaCode(generateCaptchaCode());
      setCaptchaInput('');
      return;
    }
    setCaptchaError(null);

    const receiptNum = Math.floor(1000 + Math.random() * 9000);
    const nowLabel = new Date().toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    recordExamSubmission({
      receiptId: `#PRK-${receiptNum}-CS301`,
      examTitle: 'Data Structures and Algorithms — Mid Semester Examination',
      subjectCode: 'CS-301',
      submittedAt: nowLabel,
      candidateName: studentProfile.fullName,
      candidateRollNo: studentProfile.rollNo,
      answeredCount: summary.totalAnswered,
      unansweredCount: summary.unanswered,
      markedCount: summary.marked,
      totalQuestions: STUDENT_EXAM_QUESTIONS.length,
      score: summary.score,
      totalMarks: summary.totalMarks,
    });

    try {
      window.localStorage.removeItem(STORAGE_EXAM_KEY);
    } catch {
      // Ignore storage errors
    }

    router.push('/exam/submitted');
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <main className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-primary-container text-on-primary-container inline-flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-headline text-xl font-semibold text-on-surface">
              Ready to submit your examination?
            </h1>
            <p className="font-body text-xs text-on-surface-variant">
              Data Structures and Algorithms — Mid Semester
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-4 rounded bg-success-container/50 border border-success/30">
            <p className="font-headline text-2xl font-semibold text-on-success-container tabular-nums">
              {summary.answered}
            </p>
            <p className="font-label text-xs font-medium text-on-success-container mt-1">
              Answered
            </p>
          </div>
          <div className="p-4 rounded bg-surface border border-outline-variant">
            <p className="font-headline text-2xl font-semibold text-on-surface tabular-nums">
              {summary.unanswered}
            </p>
            <p className="font-label text-xs font-medium text-on-surface-variant mt-1">
              Unanswered
            </p>
          </div>
          <div className="p-4 rounded bg-warning-container/60 border border-warning/30">
            <p className="font-headline text-2xl font-semibold text-on-warning-container tabular-nums">
              {summary.marked}
            </p>
            <p className="font-label text-xs font-medium text-on-warning-container mt-1">
              Marked
            </p>
          </div>
        </div>

        <form onSubmit={handleConfirmSubmit} className="flex flex-col gap-4">
          <p className="font-body text-sm text-on-surface-variant leading-relaxed">
            Submitting before time expires requires captcha verification. Once submitted, you
            cannot return to modify your answers.
          </p>

          <div className="flex flex-col gap-2">
            <span className="font-label text-xs font-medium text-on-surface">
              Security Captcha
            </span>
            <CaptchaCanvas
              code={captchaCode}
              onRefresh={() => {
                setCaptchaCode(generateCaptchaCode());
                setCaptchaInput('');
                setCaptchaError(null);
              }}
            />
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              Enter Captcha Code
            </span>
            <input
              type="text"
              maxLength={8}
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
              placeholder="Type the 6 characters above"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-mono text-sm tracking-widest uppercase text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
            />
          </label>

          {captchaError && (
            <div
              role="alert"
              className="px-3 py-2 rounded bg-error-container border border-error/30 text-on-error-container text-xs flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{captchaError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
            <Link
              href="/exam"
              className="w-full sm:w-auto px-5 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low text-center"
            >
              Return to Examination
            </Link>
            <button
              type="submit"
              className="w-full sm:w-auto px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              Confirm Submission
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
