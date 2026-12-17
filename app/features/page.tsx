'use client';

import React from 'react';
import Link from 'next/link';
import {
  FileEdit,
  HelpCircle,
  Sparkles,
  Shuffle,
  Calendar,
  Activity,
  ClipboardCheck,
  BarChart3,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import { PublicFooter, PublicHeader } from '@/components/public-header';

const CAPABILITIES = [
  {
    title: 'Smart Examination Creation',
    description:
      'Structured 5-step builder with marks, negative marking, attempts, and explicit rules.',
    href: '/teacher/examinations/create',
    icon: FileEdit,
    tone: 'text-primary',
  },
  {
    title: 'Question Bank Management',
    description:
      'Tag questions by subject, topic, difficulty, and type, or bulk import via CSV/Excel.',
    href: '/teacher/question-bank',
    icon: HelpCircle,
    tone: 'text-primary',
  },
  {
    title: 'AI-Assisted Question Generation',
    description:
      'Generate draft questions and answer keys with mandatory teacher review before publishing.',
    href: '/teacher/ai-assistant',
    icon: Sparkles,
    tone: 'text-primary',
  },
  {
    title: 'Randomized Examinations',
    description:
      'Shuffle question sequences and answer options uniquely for every student session.',
    href: '/teacher/examinations',
    icon: Shuffle,
    tone: 'text-secondary',
  },
  {
    title: 'Examination Scheduling',
    description:
      'Set exact start/end windows and share verified links or QR codes with classes.',
    href: '/teacher/examinations',
    icon: Calendar,
    tone: 'text-secondary',
  },
  {
    title: 'Live Monitoring',
    description:
      'Track active students, submission progress, and integrity events in real time.',
    href: '/teacher/live-monitoring',
    icon: Activity,
    tone: 'text-secondary',
  },
  {
    title: 'Automated Evaluation',
    description:
      'Instant scoring for MCQs and True/False, paired with structured descriptive grading.',
    href: '/teacher/results',
    icon: ClipboardCheck,
    tone: 'text-success',
  },
  {
    title: 'Result Analytics',
    description:
      'Score distributions, pass percentages, question-wise accuracy, and CSV exports.',
    href: '/teacher/results',
    icon: BarChart3,
    tone: 'text-success',
  },
  {
    title: 'Secure Examination Sessions',
    description:
      'Continuous auto-save, connection recovery, and timestamped submission receipts.',
    href: '/exam/instructions',
    icon: ShieldCheck,
    tone: 'text-success',
  },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-surface-container-lowest text-on-surface">
      <PublicHeader />

      <main className="flex-1 bg-surface py-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col gap-12">
          <div className="max-w-2xl">
            <p className="font-label text-xs font-medium text-primary">Platform Capabilities</p>
            <h1 className="font-display text-3xl md:text-[44px] md:leading-[52px] font-bold tracking-tight text-on-surface mt-2 text-balance">
              Built for every stage of academic assessment
            </h1>
            <p className="font-body text-base text-on-surface-variant mt-3 leading-relaxed">
              From question authoring and AI assistance to calm live monitoring and automated
              grading.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <Link
                  key={cap.title}
                  href={cap.href}
                  className="group bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col justify-between gap-4 hover:border-primary transition-colors"
                >
                  <div className="flex flex-col gap-3">
                    <Icon className={`w-6 h-6 ${cap.tone}`} aria-hidden="true" />
                    <h2 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                      {cap.title}
                    </h2>
                    <p className="font-body text-sm text-on-surface-variant leading-relaxed">
                      {cap.description}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-label text-xs font-medium text-primary">
                    <span>Open workflow</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
