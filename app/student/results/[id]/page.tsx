'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import { StudentPublishedResultItem } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';

export default function StudentResultReviewPage() {
  const params = useParams<{ id: string }>();
  const { studentPublishedResults, studentProfile } = usePariksharthi();
  const { authReady, authToken } = useFirebase();
  const [liveResults, setLiveResults] = useState<StudentPublishedResultItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const qs = studentProfile.rollNo
      ? `?rollNo=${encodeURIComponent(studentProfile.rollNo)}`
      : '';
    void safeFetchJson<{ results?: StudentPublishedResultItem[] }>(
      `/api/student/results${qs}`,
      { cache: 'no-store', credentials: 'include', headers }
    ).then((res) => {
      if (!active) return;
      if (res.ok && res.data?.results) {
        setLiveResults(res.data.results);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [authReady, authToken, studentProfile.rollNo]);

  const allResults = [...liveResults, ...studentPublishedResults];
  const result =
    allResults.find((r) => r.id === params.id || r.examId === params.id) ??
    allResults[0];

  if (loading && !result) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!result) {
    return (
      <div className="min-h-screen bg-surface text-on-surface p-8">
        <p className="text-sm text-on-surface-variant">Published result review not found.</p>
      </div>
    );
  }

  const shortTitle = result.title.split('—')[0].trim();

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-6 h-16 flex items-center justify-between">
        <Link
          href="/student/results"
          className="inline-flex items-center gap-2 font-label text-sm font-medium text-on-surface hover:text-primary"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Results</span>
        </Link>
        <span className="font-title text-xs sm:text-sm font-semibold text-on-surface tabular-nums">
          Score: {result.obtainedMarks} / {result.totalMarks} ({result.percentage.toFixed(1)}%)
        </span>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        <div>
          <h1 className="font-headline text-2xl font-bold text-on-surface">
            {shortTitle} — Answer Review
          </h1>
          <p className="font-body text-xs text-on-surface-variant mt-1">
            Showing submitted answers, correct keys, and explanations permitted by{' '}
            {result.reviewerName}.
          </p>
        </div>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="font-label text-on-surface-variant">Score Completion</span>
            <span className="font-mono font-semibold text-primary tabular-nums">
              {result.obtainedMarks} / {result.totalMarks} ({result.percentage.toFixed(1)}%)
            </span>
          </div>
          <AnimatedProgressBar
            value={result.percentage}
            minVisiblePercent={3}
            tone={result.passed ? 'success' : 'error'}
            heightClass="h-2"
            label={`${shortTitle} overall score`}
          />
        </section>

        <section className="flex flex-col gap-4">
          {result.reviews.map((item) => (
            <article
              key={item.questionId}
              className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-title text-sm font-semibold text-on-surface">
                  Question {item.questionNumber}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded font-label text-xs font-medium tabular-nums ${
                    item.isCorrect
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-error-container text-on-error-container'
                  }`}
                >
                  {item.marksAwarded} / {item.maxMarks} Marks
                </span>
              </div>

              <p className="font-body text-sm text-on-surface leading-relaxed">{item.prompt}</p>

              {item.isCorrect ? (
                <p className="font-body text-xs text-success font-medium">
                  Your Answer: {item.studentAnswer} · Correct Answer: {item.correctAnswer}
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  <p className="font-body text-xs text-error font-medium">
                    Your Answer: {item.studentAnswer}
                  </p>
                  <p className="font-body text-xs text-success font-medium">
                    Correct Answer: {item.correctAnswer}
                  </p>
                </div>
              )}

              {item.explanation && (
                <p className="font-body text-xs text-on-surface-variant bg-surface p-3 rounded border border-outline-variant leading-relaxed">
                  Explanation: {item.explanation}
                </p>
              )}
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
