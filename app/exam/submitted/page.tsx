'use client';

import React from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

export default function SubmissionSuccessfulPage() {
  const { lastSubmissionReceipt, teacherProfile } = usePariksharthi();

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <main className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-6 sm:p-8 flex flex-col items-center text-center gap-6">
        <span className="w-14 h-14 rounded-full bg-success-container text-success inline-flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
        </span>

        <div>
          <h1 className="font-headline text-2xl font-semibold text-on-surface">
            Examination Submitted Successfully
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            {lastSubmissionReceipt.examTitle}
          </p>
        </div>

        <div className="w-full bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-2.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs text-on-surface-variant">Receipt ID</span>
            <span className="font-mono text-sm font-medium text-primary tabular-nums">
              {lastSubmissionReceipt.receiptId}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs text-on-surface-variant">Submitted At</span>
            <span className="font-body text-xs text-on-surface tabular-nums">
              {lastSubmissionReceipt.submittedAt}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs text-on-surface-variant">Candidate</span>
            <span className="font-body text-xs text-on-surface">
              {
                resolveCandidateDisplay(
                  lastSubmissionReceipt.candidateName,
                  lastSubmissionReceipt.candidateRollNo
                ).formatted
              }
            </span>
          </div>
        </div>

        <p className="font-body text-xs text-on-surface-variant leading-relaxed">
          Results will appear in your Student Portal once {teacherProfile.shortName} completes
          evaluation and publishes the final grades.
        </p>

        <Link
          href="/student"
          className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 text-center"
        >
          Return to Student Dashboard
        </Link>
      </main>
    </div>
  );
}
