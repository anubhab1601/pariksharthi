'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import {
  GraduationCap,
  CloudCheck,
  Clock,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { STUDENT_EXAM_QUESTIONS } from '@/lib/seed-data';
import { AntiCheatViolationType } from '@/lib/types';
import {
  AntiCheatPrivacyShield,
  FullscreenStartGate,
  StudentWatermark,
  exitExamFullscreen,
  isCurrentlyFullscreen,
  isFullscreenSupported,
  requestExamFullscreen,
} from '@/components/exam-anti-cheat';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

const STORAGE_EXAM_KEY = 'pariksharthi_student_exam_cs301_v1';
const MAX_WARNINGS = 3;

function buildInitialAnswers(): Record<string, number[]> {
  return {
    'exam-q-1': [1],
    'exam-q-2': [1],
    'exam-q-4': [1],
    'exam-q-6': [1],
    'exam-q-7': [0],
    'exam-q-8': [2],
    'exam-q-10': [2],
    'exam-q-11': [1],
    'exam-q-13': [0],
    'exam-q-14': [1],
    'exam-q-16': [0],
    'exam-q-17': [0],
  };
}

function buildInitialVisited(): string[] {
  return Array.from({ length: 17 }, (_, i) => `exam-q-${i + 1}`);
}

function buildInitialMarked(): string[] {
  return ['exam-q-3', 'exam-q-12'];
}

export default function StudentExaminationInterfacePage() {
  const router = useRouter();
  const { studentProfile, recordExamSubmission } = usePariksharthi();
  const questions = STUDENT_EXAM_QUESTIONS;

  const [currentIndex, setCurrentIndex] = useState<number>(3);
  const [answers, setAnswers] = useState<Record<string, number[]>>(buildInitialAnswers);
  const [visitedIds, setVisitedIds] = useState<string[]>(buildInitialVisited);
  const [markedIds, setMarkedIds] = useState<string[]>(buildInitialMarked);
  const [secondsLeft, setSecondsLeft] = useState<number>(74 * 60 + 32);
  const [syncState, setSyncState] = useState<'saved' | 'saving'>('saved');

  const [examStarted, setExamStarted] = useState<boolean>(false);
  const [fullscreenSupported, setFullscreenSupported] = useState<boolean>(true);
  const [tabWarnings, setTabWarnings] = useState<number>(0);
  const [privacyShieldReason, setPrivacyShieldReason] =
    useState<AntiCheatViolationType | null>(null);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  const lastViolationAtRef = useRef<number>(0);
  const baselineSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFullscreenSupported(isFullscreenSupported());
      try {
        const raw = window.localStorage.getItem(STORAGE_EXAM_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.answers) setAnswers(parsed.answers);
          if (parsed.visitedIds) setVisitedIds(parsed.visitedIds);
          if (parsed.markedIds) setMarkedIds(parsed.markedIds);
          if (typeof parsed.currentIndex === 'number') setCurrentIndex(parsed.currentIndex);
          if (typeof parsed.secondsLeft === 'number' && parsed.secondsLeft > 0) {
            setSecondsLeft(parsed.secondsLeft);
          }
        }
      } catch {
        // Ignore storage errors
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          STORAGE_EXAM_KEY,
          JSON.stringify({ answers, visitedIds, markedIds, currentIndex, secondsLeft })
        );
      } catch {
        // Ignore storage errors
      }
      setSyncState('saved');
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [answers, visitedIds, markedIds, currentIndex, secondsLeft]);

  const handleSubmitExam = useCallback(() => {
    let score = 0;
    let totalMarks = 0;
    let answeredCount = 0;
    let unansweredCount = 0;

    questions.forEach((q) => {
      totalMarks += q.marks;
      const selected = answers[q.id] ?? [];
      const hasAnswer = selected.length > 0;
      if (hasAnswer) answeredCount += 1;
      else if (!markedIds.includes(q.id)) unansweredCount += 1;
      const correct = q.correctIndices ?? [];
      const isExact =
        selected.length === correct.length &&
        selected.every((v) => correct.includes(v));
      if (isExact) score += q.marks;
    });

    const receiptNum = Math.floor(1000 + Math.random() * 9000);
    recordExamSubmission({
      receiptId: `#PRK-${receiptNum}-CS301`,
      examTitle: 'Data Structures and Algorithms — Mid Semester Examination',
      subjectCode: 'CS-301',
      submittedAt: new Date().toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      candidateName: studentProfile.fullName,
      candidateRollNo: studentProfile.rollNo,
      answeredCount,
      unansweredCount,
      markedCount: markedIds.length,
      totalQuestions: questions.length,
      score,
      totalMarks,
    });
    try {
      window.localStorage.removeItem(STORAGE_EXAM_KEY);
    } catch {
      // Ignore
    }
    void exitExamFullscreen();
    router.push('/exam/submitted');
  }, [answers, markedIds, questions, recordExamSubmission, router, studentProfile]);

  const goToSubmitConfirmation = () => {
    try {
      window.localStorage.setItem(
        STORAGE_EXAM_KEY,
        JSON.stringify({ answers, visitedIds, markedIds, currentIndex, secondsLeft })
      );
    } catch {
      // Ignore storage errors
    }
    void exitExamFullscreen();
    router.push('/exam/submit-confirmation');
  };

  useEffect(() => {
    if (!examStarted) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          handleSubmitExam();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [examStarted, handleSubmitExam]);

  const triggerViolation = useCallback(
    (type: AntiCheatViolationType) => {
      setPrivacyShieldReason(type);
      const now = Date.now();
      if (now - lastViolationAtRef.current < 1800) return;
      lastViolationAtRef.current = now;
      setTabWarnings((w) => {
        const next = w + 1;
        if (next >= MAX_WARNINGS) {
          window.setTimeout(() => handleSubmitExam(), 600);
        }
        return next;
      });
    },
    [handleSubmitExam]
  );

  useEffect(() => {
    if (!examStarted) return;

    const onFullscreen = () => {
      if (fullscreenSupported && !isCurrentlyFullscreen()) {
        triggerViolation('fullscreen_exit');
      }
    };
    const onVisibility = () => {
      if (document.hidden) triggerViolation('tab_switch');
    };
    const onBlur = () => {
      if (!document.hidden) triggerViolation('overlay_blur');
    };
    const onResize = () => {
      const base = baselineSizeRef.current;
      if (base.w <= 0 || base.h <= 0) return;
      if (
        (base.w - window.innerWidth) / base.w > 0.28 ||
        (base.h - window.innerHeight) / base.h > 0.38
      ) {
        triggerViolation('split_screen');
      }
    };
    const onCopyBlock = (e: Event) => {
      e.preventDefault();
      setCopyNotice('Copy, text selection, and long-press search are disabled during the exam.');
      window.setTimeout(() => setCopyNotice(null), 2600);
    };
    const onSelectBlock = (e: Event) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (
        e.key === 'F12' ||
        e.key === 'PrintScreen' ||
        (mod && ['c', 'v', 'x', 'u', 'p', 's', 'a'].includes(key)) ||
        (mod && e.shiftKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
        setCopyNotice('Keyboard shortcuts and copy actions are disabled during the exam.');
        window.setTimeout(() => setCopyNotice(null), 2600);
      }
    };

    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('webkitfullscreenchange', onFullscreen);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    document.addEventListener('copy', onCopyBlock);
    document.addEventListener('cut', onCopyBlock);
    document.addEventListener('paste', onCopyBlock);
    document.addEventListener('contextmenu', onCopyBlock);
    document.addEventListener('selectstart', onSelectBlock);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('webkitfullscreenchange', onFullscreen);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('copy', onCopyBlock);
      document.removeEventListener('cut', onCopyBlock);
      document.removeEventListener('paste', onCopyBlock);
      document.removeEventListener('contextmenu', onCopyBlock);
      document.removeEventListener('selectstart', onSelectBlock);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [examStarted, fullscreenSupported, triggerViolation]);

  const handleStartExam = async () => {
    if (fullscreenSupported) {
      await requestExamFullscreen();
    }
    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    setExamStarted(true);
    setPrivacyShieldReason(null);
  };

  const handleResumeShield = async () => {
    if (fullscreenSupported && !isCurrentlyFullscreen()) {
      await requestExamFullscreen();
    }
    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    setPrivacyShieldReason(null);
  };

  const currentQuestion = questions[currentIndex];
  const currentSelected = answers[currentQuestion.id] ?? [];
  const isMarked = markedIds.includes(currentQuestion.id);

  const navigateTo = (idx: number) => {
    setSyncState('saving');
    const clamped = Math.max(0, Math.min(questions.length - 1, idx));
    const targetQ = questions[clamped];
    setCurrentIndex(clamped);
    setVisitedIds((prev) => (prev.includes(targetQ.id) ? prev : [...prev, targetQ.id]));
  };

  const selectOption = (optIndex: number) => {
    setSyncState('saving');
    const qId = currentQuestion.id;
    setAnswers((prev) => {
      if (currentQuestion.type === 'Multiple Select') {
        const cur = prev[qId] ?? [];
        const next = cur.includes(optIndex)
          ? cur.filter((i) => i !== optIndex)
          : [...cur, optIndex];
        return { ...prev, [qId]: next };
      }
      return { ...prev, [qId]: [optIndex] };
    });
  };

  const toggleMarkReview = () => {
    setSyncState('saving');
    const qId = currentQuestion.id;
    setMarkedIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const clearResponse = () => {
    setSyncState('saving');
    const qId = currentQuestion.id;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[qId];
      return next;
    });
  };

  const stats = useMemo(() => {
    let answered = 0;
    let notAnswered = 0;
    let marked = 0;
    let notVisited = 0;

    questions.forEach((q) => {
      const hasAnswer = (answers[q.id]?.length ?? 0) > 0;
      const isMark = markedIds.includes(q.id);
      const isVis = visitedIds.includes(q.id);

      if (isMark) marked += 1;
      else if (hasAnswer) answered += 1;
      else if (isVis) notAnswered += 1;
      else notVisited += 1;
    });

    const totalAnswered = questions.filter((q) => (answers[q.id]?.length ?? 0) > 0).length;
    const pct = Math.round((totalAnswered / questions.length) * 100);

    return { answered, notAnswered, marked, notVisited, totalAnswered, pct };
  }, [questions, answers, markedIds, visitedIds]);

  const formatTimer = (sec: number) => {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  if (!examStarted) {
    return (
      <FullscreenStartGate
        examTitle="Data Structures and Algorithms — Mid Semester Examination"
        studentName={studentProfile.fullName}
        rollNo={studentProfile.rollNo}
        requireFullscreen={true}
        detectOverlayBlur={true}
        blockCopySelection={true}
        autoSubmitOnMaxWarnings={true}
        maxWarnings={MAX_WARNINGS}
        fullscreenSupported={fullscreenSupported}
        onStart={handleStartExam}
      />
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-surface text-on-surface select-none"
      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' } as React.CSSProperties}
    >
      {privacyShieldReason && (
        <AntiCheatPrivacyShield
          reason={privacyShieldReason}
          violationsCount={tabWarnings}
          maxWarnings={MAX_WARNINGS}
          autoSubmitOnMaxWarnings={true}
          requireFullscreen={true}
          fullscreenSupported={fullscreenSupported}
          onResume={handleResumeShield}
        />
      )}

      <header className="sticky top-0 z-30 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/student"
              aria-label="PARIKSHARTHI Student Portal"
              className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0"
            >
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </Link>
            <div className="min-w-0">
              <p className="font-title text-sm font-semibold text-on-surface truncate">
                Data Structures and Algorithms — Mid Semester Examination
              </p>
              <p className="font-body text-xs text-on-surface-variant hidden sm:block">
                Candidate:{' '}
                {
                  resolveCandidateDisplay(
                    studentProfile.fullName,
                    studentProfile.rollNo,
                    studentProfile.email
                  ).inlineLabel
                }
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold tabular-nums ${
                tabWarnings > 0
                  ? 'bg-warning-container text-on-warning-container'
                  : 'bg-surface-container-low text-on-surface-variant border border-outline-variant'
              }`}
            >
              {tabWarnings > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-primary" />
              )}
              <span>
                Warnings: {tabWarnings}/{MAX_WARNINGS}
              </span>
            </div>

            <div
              id="sync-status"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-success-container text-on-success-container"
            >
              <CloudCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-label text-xs font-medium whitespace-nowrap">
                {syncState === 'saving' ? 'Saving...' : 'All answers saved'}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded bg-surface-container-low border border-outline-variant">
              <Clock className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <span className="font-mono text-sm font-medium text-on-surface tabular-nums">
                {formatTimer(secondsLeft)}
              </span>
            </div>
          </div>
        </div>
      </header>

      {copyNotice && (
        <div className="bg-warning-container border-b border-warning/30 px-4 py-2">
          <div className="max-w-7xl mx-auto flex items-center gap-2 text-xs text-on-warning-container font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{copyNotice}</span>
          </div>
        </div>
      )}

      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${
          privacyShieldReason ? 'blur-xl opacity-0 pointer-events-none' : ''
        }`}
      >
        <section
          aria-label="Current Question"
          className="relative overflow-hidden lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6"
        >
          <StudentWatermark
            studentName={studentProfile.fullName}
            rollNo={studentProfile.rollNo}
          />

          <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant">
            <div className="flex items-center gap-3">
              <span className="font-headline text-xl font-semibold text-on-surface tabular-nums">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label text-xs font-medium">
                {currentQuestion.type === 'Single MCQ' ? 'Single Choice MCQ' : currentQuestion.type}
              </span>
            </div>
            <span className="font-label text-xs text-on-surface-variant tabular-nums">
              {currentQuestion.marks} Marks · No negative marking
            </span>
          </div>

          <div className="relative z-20 flex flex-col gap-3">
            <p className="font-body text-base text-on-surface leading-relaxed">
              {currentQuestion.text}
            </p>
          </div>

          <fieldset className="relative z-20 flex flex-col gap-3" aria-label="Answer Options">
            <legend className="sr-only">Choose the correct option</legend>
            {(currentQuestion.options ?? []).map((opt, idx) => {
              const checked = currentSelected.includes(idx);
              const letter = String.fromCharCode(65 + idx);
              return (
                <label
                  key={`${currentQuestion.id}-opt-${idx}`}
                  className={`flex items-start gap-3.5 p-4 rounded-md cursor-pointer transition-colors ${
                    checked
                      ? 'border-2 border-primary bg-primary-container/25'
                      : 'border border-outline-variant hover:border-primary hover:bg-surface-container-low'
                  }`}
                >
                  <input
                    type={currentQuestion.type === 'Multiple Select' ? 'checkbox' : 'radio'}
                    name={currentQuestion.id}
                    checked={checked}
                    onChange={() => selectOption(idx)}
                    className="mt-1 text-primary focus:ring-primary border-outline"
                  />
                  <span
                    className={`font-label text-sm font-semibold w-6 shrink-0 ${
                      checked ? 'text-primary' : 'text-on-surface-variant'
                    }`}
                  >
                    {letter}.
                  </span>
                  <span
                    className={`font-body text-sm text-on-surface ${
                      checked ? 'font-medium' : ''
                    }`}
                  >
                    {opt}
                  </span>
                </label>
              );
            })}
          </fieldset>

          <div className="relative z-20 pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => navigateTo(currentIndex - 1)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-sm font-medium hover:bg-surface-container-low disabled:opacity-40"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                onClick={toggleMarkReview}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded font-label text-sm font-medium transition-colors ${
                  isMarked
                    ? 'bg-warning text-on-warning'
                    : 'bg-warning-container text-on-warning-container hover:opacity-95'
                }`}
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                <span>{isMarked ? 'Marked for Review' : 'Mark for Review'}</span>
              </button>

              <button
                type="button"
                onClick={clearResponse}
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded text-on-surface-variant font-label text-sm font-medium hover:bg-surface-container-low hover:text-on-surface"
              >
                Clear Response
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (currentIndex < questions.length - 1) {
                  navigateTo(currentIndex + 1);
                } else {
                  goToSubmitConfirmation();
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>
                {currentIndex < questions.length - 1 ? 'Save & Next' : 'Review & Submit'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        <aside
          aria-label="Question Navigation"
          className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Question Palette
            </h2>
            <span className="font-label text-xs text-on-surface-variant tabular-nums">
              {stats.totalAnswered} / {questions.length} Answered
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-sm bg-success inline-block shrink-0" />
              <span className="text-on-surface-variant tabular-nums">
                Answered ({stats.answered})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-sm bg-error-container border border-error inline-block shrink-0" />
              <span className="text-on-surface-variant tabular-nums">
                Not Answered ({stats.notAnswered})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-sm bg-warning-container border border-warning inline-block shrink-0" />
              <span className="text-on-surface-variant tabular-nums">
                Marked ({stats.marked})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-sm bg-surface-container-low border border-outline-variant inline-block shrink-0" />
              <span className="text-on-surface-variant tabular-nums">
                Not Visited ({stats.notVisited})
              </span>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-2" role="navigation" aria-label="Question Numbers">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              const isMark = markedIds.includes(q.id);
              const hasAnswer = (answers[q.id]?.length ?? 0) > 0;
              const isVis = visitedIds.includes(q.id);

              let btnStyle =
                'bg-surface-container-low text-on-surface-variant border border-outline-variant';
              if (isCurrent) {
                btnStyle = 'bg-primary text-on-primary ring-2 ring-primary ring-offset-2';
              } else if (isMark) {
                btnStyle =
                  'bg-warning-container text-on-warning-container border border-warning';
              } else if (hasAnswer) {
                btnStyle = 'bg-success text-on-success';
              } else if (isVis) {
                btnStyle = 'bg-error-container text-on-error-container border border-error';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => navigateTo(idx)}
                  aria-current={isCurrent ? 'true' : undefined}
                  aria-label={`Question ${idx + 1}`}
                  className={`h-10 rounded font-label text-xs font-medium tabular-nums transition-colors ${btnStyle}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <div className="w-full bg-surface-container-low rounded-full h-2 overflow-hidden">
              <div
                className="bg-primary h-full transition-all duration-200"
                style={{ width: `${stats.pct}%` }}
              />
            </div>
            <p className="font-body text-xs text-on-surface-variant tabular-nums">
              {stats.pct}% completed · Auto-submits when timer reaches 00:00:00
            </p>
          </div>
        </aside>
      </main>

      <footer className="bg-surface-container-lowest border-t border-outline-variant py-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
          <p className="font-body text-xs text-on-surface-variant tabular-nums">
            Progress: {stats.totalAnswered} answered · {stats.marked} marked for review ·{' '}
            {questions.length - stats.totalAnswered} remaining
          </p>
          <button
            type="button"
            onClick={goToSubmitConfirmation}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>Submit Examination</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
