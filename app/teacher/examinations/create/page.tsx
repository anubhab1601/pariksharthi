'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  QrCode,
  AlertTriangle,
  ShieldCheck,
  Maximize2,
  EyeOff,
  CopyX,
  Fingerprint,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { Examination, PublicClassroomSession, Question } from '@/lib/types';
import { resolveQuestionTimings } from '@/lib/timing';
import { OrganisedQuestionDraft } from '@/lib/question-parser';
import {
  QuestionGeneratorStudio,
  draftsToExamQuestions,
} from '@/components/question-generator-studio';
import { safeFetchJson } from '@/lib/safe-fetch';

const STEPS = [
  { num: 1, title: 'Basic Info', desc: 'Title, subject, course, semester' },
  { num: 2, title: 'Settings', desc: 'Duration, one-way mode, marking' },
  { num: 3, title: 'Questions', desc: 'Paste, organise & edit MCQs' },
  { num: 4, title: 'Anti-Cheat & Rules', desc: 'Protection, warnings, results' },
  { num: 5, title: 'Publish', desc: 'Review & Classroom QR launch' },
];

const COURSE_OPTIONS = ['B.Tech', 'M.Tech', 'BCA', 'MCA', 'Diploma', 'Pharmacy'] as const;
const SEMESTER_OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;

function deriveInternalSubjectCode(subject: string): string {
  const words = subject
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'EXAM';
  if (words.length === 1) return words[0].slice(0, 6);
  return words.map((w) => w[0]).join('').slice(0, 6);
}

export default function CreateExaminationPage() {
  const router = useRouter();
  const {
    teacherProfile,
    addExamination,
    addQuestionsBulk,
    updateExamination,
  } = usePariksharthi();
  const { authUser, authToken } = useFirebase();

  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [course, setCourse] = useState<'' | (typeof COURSE_OPTIONS)[number]>('');
  const [semester, setSemester] = useState<'' | (typeof SEMESTER_OPTIONS)[number]>('');
  const [totalMarksInput, setTotalMarksInput] = useState('');
  const [passingMarksInput, setPassingMarksInput] = useState('');
  const [description, setDescription] = useState('');

  // Step 2: Settings
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [isoDate, setIsoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('');
  const [randomizeQuestions, setRandomizeQuestions] = useState(
    teacherProfile.defaultRandomizeQuestions
  );
  const [randomizeOptions, setRandomizeOptions] = useState(true);
  const [oneQuestionAtATime, setOneQuestionAtATime] = useState(true);
  const [disableBackwardNavigation, setDisableBackwardNavigation] = useState(true);
  const [autoAdvanceOnQuestionTimeout, setAutoAdvanceOnQuestionTimeout] = useState(true);
  const [negativeMarking, setNegativeMarking] = useState(false);
  const [negativeMarksValue, setNegativeMarksValue] = useState(0.25);

  // Step 3: Lifted persistent state so organised questions survive all step transitions
  const [pastedText, setPastedText] = useState('');
  const [organisedDrafts, setOrganisedDrafts] = useState<OrganisedQuestionDraft[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('panel') === 'generate') {
        setStep(3);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Step 4: Single default-checked Anti-Cheat master checkbox + preserved rules + auto-release
  const [antiCheatEnabled, setAntiCheatEnabled] = useState(true);
  const [autoSubmitOnMaxWarnings, setAutoSubmitOnMaxWarnings] = useState(true);
  const [maxTabWarnings, setMaxTabWarnings] = useState(3);
  const [autoSubmitOnTimeout, setAutoSubmitOnTimeout] = useState(
    teacherProfile.defaultAutoSubmit
  );
  const [autoReleaseResultsOnEnd, setAutoReleaseResultsOnEnd] = useState(false);
  const [customRule, setCustomRule] = useState(
    'Once you advance past a question or its timer expires, it cannot be revisited.'
  );

  const [submittingStatus, setSubmittingStatus] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [launchingQr, setLaunchingQr] = useState(false);

  const cleanSubjectName = subjectName.trim() || 'General Subject';
  const derivedSubjectCode = deriveInternalSubjectCode(cleanSubjectName);
  const courseClass =
    course && semester
      ? `${course} — Semester ${semester}`
      : course
      ? course
      : semester
      ? `Semester ${semester}`
      : 'General';
  const parsedTotalMarks = Math.max(0, Number(totalMarksInput) || 0);
  const parsedPassingMarks = Math.max(0, Number(passingMarksInput) || 0);

  const selectedQuestionsList: Question[] = useMemo(
    () => draftsToExamQuestions(organisedDrafts, title.trim() || 'Untitled Examination'),
    [organisedDrafts, title]
  );

  const timingAllocation = useMemo(
    () => resolveQuestionTimings(selectedQuestionsList, durationMinutes),
    [selectedQuestionsList, durationMinutes]
  );

  const selectedQuestionsMarks = selectedQuestionsList.reduce((acc, q) => acc + q.marks, 0);

  const formatNiceDate = (iso: string) => {
    try {
      const d = new Date(`${iso}T00:00:00`);
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return iso;
    }
  };

  const formatStartTimeLabel = (hhmm: string) => {
    const trimmed = hhmm.trim();
    if (!trimmed) return 'Live Classroom QR';
    const [hStr, mStr] = trimmed.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return trimmed;
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  };

  const buildExamObject = (
    status: 'Draft' | 'Scheduled' | 'Live',
    examId: string,
    questionsForExam: Question[]
  ): Examination => ({
    id: examId,
    slug: `${derivedSubjectCode.toLowerCase()}-${Date.now().toString().slice(-4)}`,
    title: title.trim() || 'Untitled Examination',
    subject: cleanSubjectName,
    subjectCode: derivedSubjectCode,
    courseClass,
    dateLabel: formatNiceDate(isoDate),
    isoDate,
    timeLabel: formatStartTimeLabel(startTime),
    durationMinutes,
    totalMarks: selectedQuestionsMarks > 0 ? selectedQuestionsMarks : parsedTotalMarks,
    passingMarks: parsedPassingMarks,
    enrolledCount: 0,
    status,
    description,
    randomizeQuestions,
    randomizeOptions,
    oneQuestionAtATime,
    disableBackwardNavigation,
    autoAdvanceOnQuestionTimeout,
    negativeMarking,
    negativeMarksValue: negativeMarking ? negativeMarksValue : 0,
    maxTabWarnings,
    autoSubmitOnTimeout,
    requireFullscreen: antiCheatEnabled,
    detectOverlayBlur: antiCheatEnabled,
    blockCopySelection: antiCheatEnabled,
    showStudentWatermark: antiCheatEnabled,
    autoSubmitOnMaxWarnings,
    autoReleaseResultsOnEnd,
    resultsPublished: false,
    questionIds: questionsForExam.map((q) => q.id),
    rules: [
      antiCheatEnabled
        ? 'Classroom Anti-Cheat Protection enabled (fullscreen lock, overlay privacy shield, copy/shortcut block, roll number watermark)'
        : 'Standard browser examination mode',
      oneQuestionAtATime
        ? 'One question displayed at a time with strict forward-only navigation'
        : 'Standard question progression',
      autoAdvanceOnQuestionTimeout
        ? 'Automatic question advance when individual question timer reaches 00:00'
        : 'Manual progression within total exam duration',
      autoSubmitOnMaxWarnings
        ? `Automatic submission triggered after ${maxTabWarnings} integrity warnings`
        : `Faculty alert triggered after ${maxTabWarnings} integrity warnings`,
      autoSubmitOnTimeout
        ? 'Automatic submission enabled when overall timer reaches 00:00:00'
        : 'Manual submission required before timeout',
      autoReleaseResultsOnEnd
        ? 'Results release automatically to students after exam duration completes'
        : 'Results released manually by faculty',
      negativeMarking
        ? `${negativeMarksValue} negative marking on incorrect MCQ responses`
        : 'No negative marking for incorrect responses',
      ...(customRule.trim() ? [customRule.trim()] : []),
    ],
  });

  const persistExamQuestions = (examId: string, examTitle: string): Question[] => {
    const stamped = selectedQuestionsList.map((q) => ({
      ...q,
      examId,
      examTitle,
      subject: cleanSubjectName,
      subjectCode: derivedSubjectCode,
    }));
    if (stamped.length > 0) {
      addQuestionsBulk(stamped);
    }
    return stamped;
  };

  const handleSave = (status: 'Draft' | 'Scheduled') => {
    setPublishError(null);
    if (selectedQuestionsList.length > 0 && !timingAllocation.valid) {
      setPublishError(
        timingAllocation.error ?? 'Increase total exam duration for this question count.'
      );
      setStep(3);
      return;
    }
    const examId = `exam-${Date.now()}`;
    const stampedQuestions = persistExamQuestions(examId, title.trim() || 'Untitled Examination');
    const newExam = buildExamObject(status, examId, stampedQuestions);
    addExamination(newExam);
    setSubmittingStatus(
      status === 'Draft' ? 'Saved examination as Draft.' : 'Examination scheduled.'
    );
    window.setTimeout(() => {
      router.push(`/teacher/examinations/${newExam.id}`);
    }, 500);
  };

  const handlePublishAndLaunchQR = async () => {
    setPublishError(null);
    if (selectedQuestionsList.length === 0) {
      setPublishError('Organise or add at least one question before publishing.');
      setStep(3);
      return;
    }
    if (!timingAllocation.valid) {
      setPublishError(
        timingAllocation.error ?? 'Increase total exam duration for this question count.'
      );
      setStep(3);
      return;
    }

    setLaunchingQr(true);
    const examId = `exam-${Date.now()}`;
    const stampedQuestions = persistExamQuestions(examId, title.trim() || 'Untitled Examination');
    const newExam = buildExamObject('Live', examId, stampedQuestions);
    addExamination(newExam);

    const result = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
      '/api/sessions',
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          exam: newExam,
          questions: stampedQuestions,
          teacherName: authUser?.name || teacherProfile.fullName,
          teacherEmail: authUser?.email,
          status: 'Waiting for Students',
        }),
      }
    );

    if (!result.ok || !result.data?.session) {
      setPublishError(result.error || 'Failed to publish classroom session.');
      setLaunchingQr(false);
      return;
    }

    updateExamination(newExam.id, {
      status: 'Live',
      activeSessionId: result.data.session.id,
    });

    router.push(`/teacher/examinations/${newExam.id}/display`);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">Create Examination</h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Configure exam details, organise questions, and launch classroom QR access.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => handleSave('Draft')}
            className="px-4 py-2 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap"
          >
            Save as Draft
          </button>
        </div>
      </header>

      {submittingStatus && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{submittingStatus}</span>
        </div>
      )}

      {publishError && (
        <div
          role="alert"
          className="px-4 py-3 rounded border border-error/25 bg-error-container text-on-error-container text-sm font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{publishError}</span>
        </div>
      )}

      {/* 5-Step Progress Indicator */}
      <nav
        aria-label="Examination Builder Steps"
        className="bg-surface-container-lowest border border-outline-variant rounded-md p-3.5"
      >
        <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {STEPS.map((s) => {
            const isActive = step === s.num;
            const isCompleted = step > s.num;
            return (
              <li key={s.num}>
                <button
                  type="button"
                  onClick={() => setStep(s.num)}
                  className={`w-full flex items-center gap-2.5 p-2 rounded text-left transition-colors ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container'
                      : 'hover:bg-surface-container-low text-on-surface-variant'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full font-label text-xs font-medium inline-flex items-center justify-center shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-primary text-on-primary'
                        : isCompleted
                        ? 'bg-success text-on-success'
                        : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {s.num}
                  </span>
                  <span className="font-label text-xs font-medium truncate">{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step 1: Basic Info */}
      {step === 1 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="border-b border-outline-variant pb-4">
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Step 1: Basic Information
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <label className="md:col-span-2 flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Examination Title
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter examination title"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Subject</span>
              <input
                type="text"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="Enter subject name"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">Course</span>
                <select
                  value={course}
                  onChange={(e) =>
                    setCourse(e.target.value as '' | (typeof COURSE_OPTIONS)[number])
                  }
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                >
                  <option value="">Select course</option>
                  {COURSE_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">Semester</span>
                <select
                  value={semester}
                  onChange={(e) =>
                    setSemester(e.target.value as '' | (typeof SEMESTER_OPTIONS)[number])
                  }
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                >
                  <option value="">Select semester</option>
                  {SEMESTER_OPTIONS.map((sem) => (
                    <option key={sem} value={sem}>
                      {sem}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Total Marks</span>
              <input
                type="number"
                min={0}
                value={totalMarksInput}
                onChange={(e) => setTotalMarksInput(e.target.value)}
                placeholder="Enter total marks"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Passing Marks</span>
              <input
                type="number"
                min={0}
                value={passingMarksInput}
                onChange={(e) => setPassingMarksInput(e.target.value)}
                placeholder="Enter passing marks"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>

            <label className="md:col-span-2 flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Description &amp; Syllabus Scope
              </span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Enter examination description and syllabus scope"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>
          </div>

          <div className="pt-4 border-t border-outline-variant flex items-center justify-between gap-4">
            <span className="font-body text-xs text-on-surface-variant">Step 1 of 5</span>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>Continue to Settings</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Step 2: Settings */}
      {step === 2 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="border-b border-outline-variant pb-4">
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Step 2: Examination Settings
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Total Duration (Minutes)
              </span>
              <input
                type="number"
                min={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Exam Date</span>
              <input
                type="date"
                value={isoDate}
                onChange={(e) => setIsoDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Start Time</span>
              <input
                type="time"
                aria-label="Start Time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-col gap-3 border-t border-outline-variant pt-4">
            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">One question at a time</span>
              <input
                type="checkbox"
                checked={oneQuestionAtATime}
                onChange={(e) => setOneQuestionAtATime(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">
                Strict one-way navigation (disable returning to completed questions)
              </span>
              <input
                type="checkbox"
                checked={disableBackwardNavigation}
                onChange={(e) => setDisableBackwardNavigation(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">
                Auto-advance on individual question timeout
              </span>
              <input
                type="checkbox"
                checked={autoAdvanceOnQuestionTimeout}
                onChange={(e) => setAutoAdvanceOnQuestionTimeout(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">
                Shuffle question order per student
              </span>
              <input
                type="checkbox"
                checked={randomizeQuestions}
                onChange={(e) => setRandomizeQuestions(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">
                Shuffle MCQ option order per student
              </span>
              <input
                type="checkbox"
                checked={randomizeOptions}
                onChange={(e) => setRandomizeOptions(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <span className="font-body text-sm text-on-surface">
                Enable negative marking for incorrect MCQs
              </span>
              <input
                type="checkbox"
                checked={negativeMarking}
                onChange={(e) => setNegativeMarking(e.target.checked)}
                className="rounded text-primary focus:ring-primary border-outline"
              />
            </label>

            {negativeMarking && (
              <label className="flex items-center gap-3 pl-2">
                <span className="font-label text-xs text-on-surface-variant">
                  Penalty per incorrect answer:
                </span>
                <input
                  type="number"
                  step="0.25"
                  value={negativeMarksValue}
                  onChange={(e) => setNegativeMarksValue(Number(e.target.value) || 0)}
                  className="w-24 px-3 py-1.5 rounded border border-outline-variant text-sm tabular-nums"
                />
              </label>
            )}
          </div>

          <div className="pt-4 border-t border-outline-variant flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>Continue to Questions</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Step 3: Questions (Lifted Persistent State, Paste-First, No Question Bank) */}
      {step === 3 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-5">
          <div className="border-b border-outline-variant pb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-headline text-xl font-semibold text-on-surface">
                Step 3: Questions
              </h2>
              <p className="font-body text-xs text-on-surface-variant mt-1 tabular-nums">
                {selectedQuestionsList.length} selected question(s) · {selectedQuestionsMarks}{' '}
                Marks
              </p>
            </div>
          </div>

          {!timingAllocation.valid && selectedQuestionsList.length > 0 && (
            <div
              role="alert"
              className="px-4 py-3 rounded-md border border-error/40 bg-error-container text-on-error-container text-xs font-medium"
            >
              {timingAllocation.error}
            </div>
          )}

          <QuestionGeneratorStudio
            defaultSubject={cleanSubjectName}
            defaultSubjectCode={derivedSubjectCode}
            defaultExamTitle={title.trim() || 'Untitled Examination'}
            pastedText={pastedText}
            onPastedTextChange={setPastedText}
            drafts={organisedDrafts}
            onDraftsChange={setOrganisedDrafts}
          />

          <div className="pt-4 border-t border-outline-variant flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>Continue to Rules</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Step 4: Anti-Cheat & Rules (Single Default-Checked Anti-Cheat Box + Preserved Lower Fields + Auto-Release) */}
      {step === 4 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="border-b border-outline-variant pb-4 flex items-center justify-between gap-3">
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Step 4: Anti-Cheat &amp; Examination Rules
            </h2>
            {antiCheatEnabled && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Protection Active</span>
              </span>
            )}
          </div>

          <div className="rounded-md border border-outline-variant bg-surface p-5 flex flex-col gap-3.5">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={antiCheatEnabled}
                onChange={(e) => setAntiCheatEnabled(e.target.checked)}
                className="w-4 h-4 rounded text-primary focus:ring-primary border-outline shrink-0"
              />
              <span className="font-title text-sm font-semibold text-on-surface">
                Enable Classroom Anti-Cheat Protection
              </span>
            </label>

            <ul className="pl-7 flex flex-col gap-1.5 font-body text-xs text-on-surface-variant list-disc">
              <li>
                Enforces mandatory fullscreen mode; exiting fullscreen hides the question and logs
                a warning.
              </li>
              <li>
                Activates an instant privacy shield on Circle to Search, floating overlays, tab
                switches, or split-screen.
              </li>
              <li>
                Blocks text selection, copy/paste, long-press search menus, and restricted
                shortcuts.
              </li>
              <li>
                Displays a subtle student name and roll-number watermark across the exam screen.
              </li>
            </ul>
          </div>

          {/* Preserved Lower Rules Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-outline-variant">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Maximum Integrity Warnings Allowed
              </span>
              <input
                type="number"
                min={1}
                max={10}
                value={maxTabWarnings}
                onChange={(e) => setMaxTabWarnings(Math.max(1, Number(e.target.value) || 3))}
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
              />
              <span className="font-body text-xs text-on-surface-variant">
                Recommended: 3 warnings before auto-submit.
              </span>
            </label>

            <div className="flex flex-col justify-center gap-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSubmitOnMaxWarnings}
                  onChange={(e) => setAutoSubmitOnMaxWarnings(e.target.checked)}
                  className="rounded text-primary focus:ring-primary border-outline"
                />
                <span className="font-body text-sm text-on-surface">
                  Auto-submit &amp; lock exam after {maxTabWarnings} warnings
                </span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSubmitOnTimeout}
                  onChange={(e) => setAutoSubmitOnTimeout(e.target.checked)}
                  className="rounded text-primary focus:ring-primary border-outline"
                />
                <span className="font-body text-sm text-on-surface">
                  Auto-submit when countdown reaches 00:00:00
                </span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoReleaseResultsOnEnd}
                  onChange={(e) => setAutoReleaseResultsOnEnd(e.target.checked)}
                  className="rounded text-primary focus:ring-primary border-outline"
                />
                <span className="font-body text-sm text-on-surface">
                  Auto-release results to students after exam duration ends
                </span>
              </label>
            </div>

            <label className="md:col-span-2 flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Additional Student Instruction
              </span>
              <textarea
                rows={3}
                value={customRule}
                onChange={(e) => setCustomRule(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
              />
            </label>
          </div>

          <div className="pt-4 border-t border-outline-variant flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
            >
              <span>Review &amp; Publish</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Step 5: Preview & Publish (Kept Intact) */}
      {step === 5 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="border-b border-outline-variant pb-4">
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Step 5: Preview &amp; Publish
            </h2>
            <p className="font-body text-xs text-on-surface-variant mt-1">
              Verify paper summary, timing policy, and launch live classroom QR authentication.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-surface border border-outline-variant rounded p-4">
            <div>
              <p className="font-label text-xs text-on-surface-variant">Subject</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1">
                {cleanSubjectName}
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Schedule</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {formatNiceDate(isoDate)}, {formatStartTimeLabel(startTime)}
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Duration &amp; Marks</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {durationMinutes} min · {selectedQuestionsMarks || parsedTotalMarks} Marks
              </p>
            </div>
            <div>
              <p className="font-label text-xs text-on-surface-variant">Questions &amp; Mode</p>
              <p className="font-title text-sm font-semibold text-on-surface mt-1 tabular-nums">
                {selectedQuestionsList.length} Qs ·{' '}
                {disableBackwardNavigation ? 'Strict One-Way' : 'Flexible'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="font-title text-sm font-semibold text-on-surface">
              {title.trim() || 'Untitled Examination'}
            </h3>
            {description.trim() && (
              <p className="font-body text-sm text-on-surface-variant">{description}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {antiCheatEnabled && (
                <>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary-container/50 text-primary font-label text-xs font-medium">
                    <Maximize2 className="w-3 h-3" /> Fullscreen Lock
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary-container/50 text-primary font-label text-xs font-medium">
                    <EyeOff className="w-3 h-3" /> Circle to Search Shield
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary-container/50 text-primary font-label text-xs font-medium">
                    <CopyX className="w-3 h-3" /> Copy &amp; Long-Press Lock
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary-container/50 text-primary font-label text-xs font-medium">
                    <Fingerprint className="w-3 h-3" /> Roll No. Watermark
                  </span>
                </>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-warning-container text-on-warning-container font-label text-xs font-medium">
                {autoSubmitOnMaxWarnings
                  ? `Auto-submit at ${maxTabWarnings} warnings`
                  : `Alert at ${maxTabWarnings} warnings`}
              </span>
              {autoReleaseResultsOnEnd && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                  Auto-release results on completion
                </span>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleSave('Draft')}
                className="px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
              >
                Save as Draft
              </button>
              <button
                type="button"
                onClick={() => handleSave('Scheduled')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Schedule Examination</span>
              </button>
              <button
                type="button"
                disabled={launchingQr}
                onClick={handlePublishAndLaunchQR}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
              >
                <QrCode className="w-4 h-4" />
                <span>{launchingQr ? 'Starting Session...' : 'Publish & Launch Classroom QR'}</span>
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
