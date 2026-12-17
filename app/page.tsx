'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  GraduationCap,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  Check,
  FileEdit,
  Sparkles,
  Activity,
  Folders,
  CloudCheck,
  BarChart3,
  UserCheck,
  BookOpen,
  ChevronDown,
  Clock,
  AlertTriangle,
} from 'lucide-react';
const LANDING_PREVIEW_ROWS = [
  {
    studentId: 'preview-1',
    name: 'Ananya Sahoo',
    rollNo: '2201020114',
    answeredCount: 18,
    totalQuestions: 20,
    status: 'Submitted' as const,
  },
  {
    studentId: 'preview-2',
    name: 'Rohan Mohanty',
    rollNo: '2201020142',
    answeredCount: 14,
    totalQuestions: 20,
    status: 'In Progress' as const,
  },
  {
    studentId: 'preview-3',
    name: 'Priya Swain',
    rollNo: '2201020189',
    answeredCount: 11,
    totalQuestions: 20,
    status: 'Requires Attention' as const,
  },
];

export default function LandingPage() {
  const [secondsLeft, setSecondsLeft] = useState(42 * 60 + 18);
  const [openFaq, setOpenFaq] = useState<number>(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 42 * 60 + 18));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const formatTimer = (total: number) => {
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  const previewRows = LANDING_PREVIEW_ROWS;

  const faqs = [
    {
      q: 'What happens if a student loses internet connection mid-exam?',
      a: 'All selected responses are saved continuously. When the student reconnects, they resume from their exact question with full answer history preserved.',
    },
    {
      q: 'Are AI-generated questions published automatically?',
      a: 'No. Teachers must review, edit if needed, and explicitly accept each AI-generated question and answer key before adding it to a question bank or examination.',
    },
    {
      q: 'Can we import existing MCQ banks from Excel or CSV?',
      a: 'Yes. PARIKSHARTHI includes a bulk import workflow with sample templates, column mapping, and row-level validation before saving.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-surface-container-lowest text-on-surface">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-surface-container-lowest/95 backdrop-blur border-b border-outline-variant">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <Link
            href="/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-headline text-lg font-bold text-on-surface tracking-tight">
              PARIKSHARTHI
            </span>
          </Link>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            <Link
              href="/features"
              className="font-label text-sm font-medium text-on-surface-variant hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </Link>
            <a
              href="#how-it-works"
              className="font-label text-sm font-medium text-on-surface-variant hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <Link
              href="/about"
              className="font-label text-sm font-medium text-on-surface-variant hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              About
            </Link>
            <Link
              href="/login"
              className="font-label text-sm font-medium text-on-surface-variant hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </Link>
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/login"
              className="md:hidden inline-flex items-center justify-center px-3.5 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap shrink-0"
            >
              Login
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-opacity whitespace-nowrap shrink-0"
            >
              Register
            </Link>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="bg-surface border-b border-outline-variant">
          <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="lg:col-span-6 flex flex-col gap-6"
            >
              <div className="inline-flex items-center gap-2 self-start text-sm font-medium text-primary">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>C. V. Raman Global University · Smarter Assessments</span>
              </div>

              <h1 className="font-display text-3xl md:text-[44px] md:leading-[52px] font-bold tracking-tight text-on-surface text-balance">
                Examinations Made Smarter. Assessments Made Fairer.
              </h1>

              <p className="font-body text-base leading-relaxed text-on-surface-variant max-w-prose">
                PARIKSHARTHI is the integrity-first online examination platform for C. V. Raman
                Global University. Sign in with your institutional credentials or register as a new
                student to begin.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-opacity whitespace-nowrap"
                >
                  <span>Login to Portal</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-sm font-medium hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors whitespace-nowrap"
                >
                  <span>Student Register</span>
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2 text-on-surface-variant text-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  <span>Instant auto-save &amp; session recovery</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  <span>Transparent violation audit logs</span>
                </div>
              </div>
            </motion.div>

            {/* Realistic Product Dashboard Preview */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.08 }}
              className="lg:col-span-6"
            >
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
                <div className="bg-surface-container-low border-b border-outline-variant px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-on-surface min-w-0">
                    <Activity className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Live Monitoring · Data Structures &amp; Algorithms
                    </span>
                  </div>
                  <span className="font-mono text-sm font-medium text-primary tabular-nums whitespace-nowrap shrink-0 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatTimer(secondsLeft)} left
                  </span>
                </div>

                <div className="p-5 flex flex-col gap-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-surface border border-outline-variant rounded p-3.5">
                      <p className="font-label text-xs text-on-surface-variant">Attempting</p>
                      <p className="font-headline text-2xl font-semibold text-on-surface tabular-nums mt-1">
                        114
                      </p>
                    </div>
                    <div className="bg-surface border border-outline-variant rounded p-3.5">
                      <p className="font-label text-xs text-on-surface-variant">Submitted</p>
                      <p className="font-headline text-2xl font-semibold text-success tabular-nums mt-1">
                        8
                      </p>
                    </div>
                    <div className="bg-surface border border-outline-variant rounded p-3.5">
                      <p className="font-label text-xs text-on-surface-variant">Flagged Events</p>
                      <p className="font-headline text-2xl font-semibold text-warning tabular-nums mt-1">
                        2
                      </p>
                    </div>
                  </div>

                  <div className="border border-outline-variant rounded overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-surface-container-low border-b border-outline-variant">
                        <tr>
                          <th className="px-3.5 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                            Student
                          </th>
                          <th className="px-3.5 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                            Progress
                          </th>
                          <th className="px-3.5 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {previewRows.map((row) => (
                          <tr key={row.studentId}>
                            <td className="px-3.5 py-2.5">
                              <p className="font-body text-sm font-medium text-on-surface">
                                {row.name}
                              </p>
                              <p className="font-mono text-xs text-on-surface-variant tabular-nums">
                                {row.rollNo}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-body text-xs text-on-surface-variant tabular-nums">
                              {row.answeredCount} / {row.totalQuestions} answered
                            </td>
                            <td className="px-3.5 py-2.5">
                              {row.status === 'Submitted' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium whitespace-nowrap">
                                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                  Submitted
                                </span>
                              )}
                              {row.status === 'In Progress' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label text-xs font-medium whitespace-nowrap">
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  In Progress
                                </span>
                              )}
                              {row.status === 'Requires Attention' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-xs font-medium whitespace-nowrap">
                                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                  Requires Attention
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1">
                    <span>CS-301 · B.Tech Semester V</span>
                    <Link
                      href="/teacher/live-monitoring"
                      className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                    >
                      Inspect full monitor <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Feature Highlights */}
        <section id="features" className="py-16 lg:py-20 bg-surface-container-lowest">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-headline text-3xl font-bold text-on-surface mb-3 text-balance">
                Everything required to run reliable institutional exams
              </h2>
              <p className="font-body text-base text-on-surface-variant">
                Designed around real university workflows—from reusable question banks to automated
                evaluation.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <Link
                href="/teacher/examinations/create"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
                  <FileEdit className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  Structured Exam Builder
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Configure timing, randomization, negative marking, and integrity rules in a clear
                  5-step flow.
                </p>
              </Link>

              <Link
                href="/teacher/ai-assistant"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  AI Question Assistant
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Draft topic-aligned MCQs and short-answer questions in seconds, with mandatory
                  faculty review.
                </p>
              </Link>

              <Link
                href="/teacher/live-monitoring"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
                  <Activity className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  Calm Live Monitoring
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Track active attempts, submission progress, and integrity events without intrusive
                  or noisy alerts.
                </p>
              </Link>

              <Link
                href="/teacher/question-bank"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-secondary-container text-on-secondary-container inline-flex items-center justify-center">
                  <Folders className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  Reusable Question Bank
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Organize questions by subject, topic, and difficulty, or import hundreds via
                  CSV/Excel.
                </p>
              </Link>

              <Link
                href="/exam"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-secondary-container text-on-secondary-container inline-flex items-center justify-center">
                  <CloudCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  Resilient Student Sessions
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Every response auto-saves continuously, protecting students from brief network
                  drops.
                </p>
              </Link>

              <Link
                href="/teacher/results"
                className="group bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3 hover:border-primary transition-colors"
              >
                <span className="w-10 h-10 rounded bg-secondary-container text-on-secondary-container inline-flex items-center justify-center">
                  <BarChart3 className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="font-title text-lg font-semibold text-on-surface group-hover:text-primary transition-colors">
                  Results &amp; Item Analytics
                </h3>
                <p className="font-body text-sm text-on-surface-variant">
                  Auto-grade objective papers, review descriptive answers, and export CSV reports in
                  one click.
                </p>
              </Link>
            </div>
          </div>
        </section>

        {/* Teacher & Student Benefits */}
        <section className="py-16 bg-surface border-y border-outline-variant">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 flex flex-col gap-5">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center">
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-2xl font-semibold text-on-surface">
                  Built for Teachers &amp; Faculty
                </h2>
              </div>
              <p className="font-body text-sm text-on-surface-variant">
                Cut examination setup and grading hours while keeping complete control over academic
                rigor.
              </p>
              <ul className="flex flex-col gap-3 text-sm text-on-surface">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Randomize question order and answer choices per student</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Share direct examination links and printable QR codes</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Control when results and answer explanations become visible</span>
                </li>
              </ul>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 flex flex-col gap-5">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded bg-secondary-container text-on-secondary-container inline-flex items-center justify-center">
                  <BookOpen className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-2xl font-semibold text-on-surface">
                  Calm &amp; Clear for Students
                </h2>
              </div>
              <p className="font-body text-sm text-on-surface-variant">
                A distraction-free examination canvas that works smoothly on laptops, tablets, and
                phones.
              </p>
              <ul className="flex flex-col gap-3 text-sm text-on-surface">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-secondary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Readable instructions and explicit acknowledgement before start</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-secondary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>One-click Mark for Review and visual question palette</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-secondary mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Instant submission receipt ID and timestamped confirmation</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="py-16 lg:py-20 bg-surface-container-lowest">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-headline text-3xl font-bold text-on-surface mb-3">
                How PARIKSHARTHI works
              </h2>
              <p className="font-body text-base text-on-surface-variant">
                Three straightforward stages from paper preparation to published results.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="border border-outline-variant rounded-md p-6 bg-surface flex flex-col gap-3">
                <span className="font-mono text-sm font-medium text-primary">01. Prepare &amp; Schedule</span>
                <p className="font-body text-sm text-on-surface-variant">
                  Build your exam from your question bank, CSV import, or AI Assistant, then set
                  timing and integrity rules.
                </p>
              </div>
              <div className="border border-outline-variant rounded-md p-6 bg-surface flex flex-col gap-3">
                <span className="font-mono text-sm font-medium text-primary">02. Conduct &amp; Monitor</span>
                <p className="font-body text-sm text-on-surface-variant">
                  Students join with verified credentials while faculty view live progress, sync
                  status, and flagged events.
                </p>
              </div>
              <div className="border border-outline-variant rounded-md p-6 bg-surface flex flex-col gap-3">
                <span className="font-mono text-sm font-medium text-primary">03. Evaluate &amp; Publish</span>
                <p className="font-body text-sm text-on-surface-variant">
                  Objective answers grade automatically. Review descriptive responses, add feedback,
                  and publish results.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Integrity & AI Preparation */}
        <section id="integrity" className="py-16 bg-surface border-y border-outline-variant">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 flex flex-col gap-4">
              <p className="font-label text-xs font-semibold text-success">
                Integrity-First · Verified Audit Logs
              </p>
              <h2 className="font-headline text-2xl font-semibold text-on-surface">
                Transparent rules, fair violation tracking
              </h2>
              <p className="font-body text-sm text-on-surface-variant leading-relaxed">
                Students see every rule before the timer starts. Tab switches, focus loss, and
                connection events are logged with timestamps so faculty can make fair,
                evidence-based decisions.
              </p>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 flex flex-col gap-4">
              <p className="font-label text-xs font-semibold text-primary">
                AI-Assisted Prep · Human-in-the-Loop
              </p>
              <h2 className="font-headline text-2xl font-semibold text-on-surface">
                Human-reviewed AI question generation
              </h2>
              <p className="font-body text-sm text-on-surface-variant leading-relaxed">
                Generate balanced question sets by subject, difficulty, and Bloom level. Every
                generated question and answer key is editable and requires explicit teacher approval
                before entering an exam.
              </p>
            </div>
          </div>
        </section>

        {/* Testimonials & FAQ */}
        <section id="about" className="py-16 lg:py-20 bg-surface-container-lowest">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5 flex flex-col gap-6">
              <div>
                <h2 className="font-headline text-2xl font-semibold text-on-surface mb-2">
                  Trusted by academic teams
                </h2>
                <p className="font-body text-xs text-on-surface-variant">
                  Institutional faculty and student feedback
                </p>
              </div>

              <blockquote className="bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3">
                <p className="font-body text-sm text-on-surface leading-relaxed">
                  &ldquo;Setting up our Data Structures mid-semester paper for 180 students took
                  twenty minutes instead of an entire afternoon.&rdquo;
                </p>
                <footer className="font-label text-xs text-on-surface-variant">
                  Dr. Kavita Nair · Dept. of Computer Science
                </footer>
              </blockquote>

              <blockquote className="bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-3">
                <p className="font-body text-sm text-on-surface leading-relaxed">
                  &ldquo;The exam screen stays calm and focused. Even when hostel Wi-Fi flickered,
                  my answers were already saved.&rdquo;
                </p>
                <footer className="font-label text-xs text-on-surface-variant">
                  Arjun Mehta · B.Tech Semester V Student
                </footer>
              </blockquote>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-4">
              <h2 className="font-headline text-2xl font-semibold text-on-surface mb-2">
                Frequently asked questions
              </h2>

              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={faq.q}
                    className="bg-surface border border-outline-variant rounded-md overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      aria-expanded={isOpen}
                      className="w-full p-5 text-left flex items-center justify-between gap-4 font-title text-base font-semibold text-on-surface hover:bg-surface-container-low/50 transition-colors"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown
                        className={`w-5 h-5 text-on-surface-variant shrink-0 transition-transform duration-150 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 pt-0">
                        <p className="font-body text-sm text-on-surface-variant leading-relaxed">
                          {faq.a}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-surface border-t border-outline-variant py-12">
        <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center">
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline text-base font-bold text-on-surface">
                PARIKSHARTHI
              </span>
            </div>
            <p className="font-body text-xs text-on-surface-variant max-w-sm leading-relaxed">
              Smarter Examinations. Fairer Assessments. Built for colleges, universities, and modern
              academic teams.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="font-title text-sm font-semibold text-on-surface">Platform</h3>
            <Link href="/features" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Features Overview
            </Link>
            <Link href="/about" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              About &amp; Contact
            </Link>
            <Link href="/login" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Portal Sign In
            </Link>
            <Link href="/register" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Create Account
            </Link>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="font-title text-sm font-semibold text-on-surface">Portals</h3>
            <Link href="/teacher" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Teacher Portal
            </Link>
            <Link href="/student" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Student Portal
            </Link>
            <Link href="/admin" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Admin Portal
            </Link>
            <Link href="/exam/instructions" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              Exam Instructions &amp; Runner
            </Link>
            <Link href="/system-states" className="font-body text-xs text-on-surface-variant hover:text-on-surface">
              System &amp; Recovery States
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
