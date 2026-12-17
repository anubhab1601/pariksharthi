'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { QuestionGeneratorStudio } from '@/components/question-generator-studio';

export default function AIQuestionAssistantPage() {
  return (
    <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">
            Exam Question Prompt &amp; Organiser
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Generate, paste, and organise questions directly inside Create Exam.
          </p>
        </div>
        <Link
          href="/teacher/examinations/create"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 self-start sm:self-auto whitespace-nowrap"
        >
          <span>Open Create Exam</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </header>

      <QuestionGeneratorStudio />
    </main>
  );
}
