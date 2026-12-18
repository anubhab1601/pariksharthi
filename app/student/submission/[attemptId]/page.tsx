'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CheckCircle2, GraduationCap, ArrowRight, Loader2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { PublicStudentAttempt } from '@/lib/types';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

export default function StudentAttemptSubmissionPage() {
  const params = useParams<{ attemptId: string }>();
  const { recordExamSubmission } = usePariksharthi();
  const recordedRef = useRef(false);

  const [attempt, setAttempt] = useState<PublicStudentAttempt | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadReceipt = async () => {
      try {
        const res = await fetch(`/api/attempts/${params.attemptId}`, { cache: 'no-store' });
        const data = await res.json();
        if (active && res.ok && data.attempt) {
          setAttempt(data.attempt);
          if (data.attempt.receipt && !recordedRef.current) {
            recordedRef.current = true;
            recordExamSubmission(data.attempt.receipt);
          }
        }
      } catch {
        // Ignore transient load error
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadReceipt();
    return () => {
      active = false;
    };
  }, [params.attemptId, recordExamSubmission]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const receipt = attempt?.receipt;

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-6 h-16 flex items-center justify-between">
        <Link href="/student" className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center">
            <GraduationCap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-base font-bold text-on-surface">PARIKSHARTHI</span>
        </Link>
        <span className="font-mono text-xs text-on-surface-variant">
          {receipt?.receiptId ?? params.attemptId}
        </span>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-10 flex items-center">
        <section className="w-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="flex flex-col items-center text-center gap-3 pb-6 border-b border-outline-variant">
            <div className="w-12 h-12 rounded-full bg-success-container text-on-success-container inline-flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface">
              Submission Complete
            </h1>
            <p className="font-body text-sm text-on-surface-variant max-w-md">
              Your responses have been permanently recorded and evaluated on the server. Results and
              explanations become visible once published by your teacher.
            </p>
          </div>

          {receipt && (
            <div className="flex flex-col gap-4">
              <div className="bg-surface border border-outline-variant rounded p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-label font-medium text-on-surface-variant">
                    Examination Completion
                  </span>
                  <span className="font-mono font-semibold text-success tabular-nums">
                    {receipt.answeredCount} / {receipt.totalQuestions} Answered (
                    {Math.round(
                      (receipt.answeredCount / Math.max(1, receipt.totalQuestions)) * 100
                    )}
                    %)
                  </span>
                </div>
                <AnimatedProgressBar
                  value={receipt.answeredCount}
                  max={Math.max(1, receipt.totalQuestions)}
                  minVisiblePercent={receipt.answeredCount > 0 ? 4 : 0}
                  tone="success"
                  heightClass="h-2"
                  label="Questions answered completion"
                />
              </div>

              <div className="grid grid-cols-2 gap-4 bg-surface border border-outline-variant rounded p-4 text-xs">
                <div>
                  <p className="text-on-surface-variant">Examination</p>
                  <p className="font-semibold text-on-surface mt-0.5">{receipt.examTitle}</p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Receipt Reference</p>
                  <p className="font-mono font-semibold text-primary mt-0.5">{receipt.receiptId}</p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Candidate</p>
                  <p className="font-semibold text-on-surface mt-0.5">
                    {resolveCandidateDisplay(receipt.candidateName, receipt.candidateRollNo).formatted}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Submitted At</p>
                  <p className="font-semibold text-on-surface mt-0.5 tabular-nums">
                    {receipt.submittedAt}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Questions Answered</p>
                  <p className="font-semibold text-success mt-0.5 tabular-nums">
                    {receipt.answeredCount} / {receipt.totalQuestions}
                  </p>
                </div>
                <div>
                  <p className="text-on-surface-variant">Result Publication</p>
                  <p className="font-semibold text-on-surface mt-0.5 tabular-nums">
                    {receipt.score >= 0
                      ? `${receipt.score} / ${receipt.totalMarks} Marks`
                      : 'Pending Teacher Publication'}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/student/results"
              className="px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              View Published Results
            </Link>
            <Link
              href="/student"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>Return to Student Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
