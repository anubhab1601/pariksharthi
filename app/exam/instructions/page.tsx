'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap, ArrowRight } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';

function ExamInstructionsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const examId = searchParams.get('examId') ?? 'exam-cs301';
  const { examinations, studentProfile } = usePariksharthi();

  const exam = examinations.find((e) => e.id === examId) ?? examinations[0];
  const [acknowledged, setAcknowledged] = useState(true);

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center">
            <GraduationCap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-base font-bold text-on-surface">PARIKSHARTHI</span>
        </Link>
        <span className="font-body text-xs text-on-surface-variant">
          {studentProfile.fullName} · {studentProfile.rollNo}
        </span>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <header className="border-b border-outline-variant pb-5">
            <p className="font-label text-xs font-medium text-primary">
              {exam?.subjectCode ?? 'CS-301'} · Examination Instructions
            </p>
            <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface mt-1">
              {exam?.title ?? 'Data Structures and Algorithms — Mid Semester'}
            </h1>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 pt-4 border-t border-outline-variant">
              <div>
                <p className="font-label text-xs text-on-surface-variant">Duration</p>
                <p className="font-title text-sm font-semibold tabular-nums mt-0.5">
                  {exam?.durationMinutes ?? 90} Minutes
                </p>
              </div>
              <div>
                <p className="font-label text-xs text-on-surface-variant">Questions</p>
                <p className="font-title text-sm font-semibold tabular-nums mt-0.5">
                  30 Questions
                </p>
              </div>
              <div>
                <p className="font-label text-xs text-on-surface-variant">Total Marks</p>
                <p className="font-title text-sm font-semibold tabular-nums mt-0.5">
                  {exam?.totalMarks ?? 60} Marks
                </p>
              </div>
              <div>
                <p className="font-label text-xs text-on-surface-variant">Window</p>
                <p className="font-title text-sm font-semibold tabular-nums mt-0.5">
                  10:00 – 11:30 AM
                </p>
              </div>
            </div>
          </header>

          <section className="flex flex-col gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Navigation &amp; Auto-Submission Policy
            </h2>
            <ul className="flex flex-col gap-2 font-body text-sm text-on-surface-variant leading-relaxed">
              <li>
                • You may move freely between questions using Previous, Save &amp; Next, or the
                Question Palette.
              </li>
              <li>
                • Answers save automatically. If your connection drops briefly, your responses
                remain preserved.
              </li>
              <li>
                • The examination automatically submits when the countdown timer reaches 00:00:00.
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Integrity &amp; Technical Guidelines
            </h2>
            <ul className="flex flex-col gap-2 font-body text-sm text-on-surface-variant leading-relaxed">
              <li>
                • Remain in the examination tab. Switching tabs or losing window focus is logged for
                faculty review.
              </li>
              <li>
                • Do not refresh the browser or open external developer tools during an active
                attempt.
              </li>
            </ul>
          </section>

          <label className="flex items-start gap-3 p-4 rounded bg-surface border border-outline-variant cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 rounded text-primary focus:ring-primary border-outline"
            />
            <span className="font-body text-sm text-on-surface">
              I have read and understood the examination instructions, integrity policy, and
              automatic submission rules.
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <Link
              href="/student"
              className="px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              Back to Dashboard
            </Link>
            <button
              type="button"
              disabled={!acknowledged}
              onClick={() => router.push('/student/scan')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>Scan Classroom QR to Begin</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function ExaminationInstructionsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6 text-sm text-on-surface-variant">
          Loading examination instructions...
        </div>
      }
    >
      <ExamInstructionsInner />
    </Suspense>
  );
}
