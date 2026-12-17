'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowUp, ArrowDown, Trash2, Plus, CheckCircle2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { DifficultyLevel, Question, QuestionType } from '@/lib/types';

function QuestionFormPanel({
  initialQuestion,
  questionNumber,
  isNewDraft,
  isLockedByLiveSession,
  onSave,
  onDelete,
}: {
  initialQuestion: Question;
  questionNumber: number;
  isNewDraft: boolean;
  isLockedByLiveSession: boolean;
  onSave: (draft: Question) => void;
  onDelete: (id: string) => void;
}) {
  const [draft, setDraft] = useState<Question>(initialQuestion);

  const toggleCorrectIndex = (idx: number) => {
    if (isLockedByLiveSession) return;
    if (draft.type === 'Multiple Select') {
      const current = draft.correctIndices ?? [];
      const next = current.includes(idx)
        ? current.filter((i) => i !== idx)
        : [...current, idx];
      setDraft({ ...draft, correctIndices: next });
    } else {
      setDraft({ ...draft, correctIndices: [idx] });
    }
  };

  return (
    <section
      aria-label="Edit Selected Question"
      className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant">
        <h2 className="font-title text-lg font-semibold text-on-surface">
          {isNewDraft ? 'New Question' : `Editing Question ${questionNumber}`}
        </h2>
        <div className="flex items-center gap-2">
          {!isNewDraft && (
            <button
              type="button"
              disabled={isLockedByLiveSession}
              onClick={() => onDelete(draft.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-error hover:bg-error-container font-label text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Delete Question</span>
            </button>
          )}
          <button
            type="button"
            disabled={isLockedByLiveSession}
            onClick={() => onSave(draft)}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Save Changes
          </button>
        </div>
      </div>

      {isLockedByLiveSession && (
        <div className="px-4 py-3 rounded border border-warning/30 bg-warning-container text-on-warning-container text-xs font-medium">
          This examination is currently Live. Question structure, timing, and answer keys are locked to protect in-progress student attempts.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">
            Question Type
          </span>
          <select
            value={draft.type}
            disabled={isLockedByLiveSession}
            onChange={(e) => {
              const nextType = e.target.value as QuestionType;
              const nextOptions =
                nextType === 'True / False'
                  ? ['True', 'False']
                  : nextType === 'Short Answer' || nextType === 'Descriptive'
                  ? undefined
                  : draft.options?.length
                  ? draft.options
                  : ['Option A', 'Option B', 'Option C', 'Option D'];
              setDraft({
                ...draft,
                type: nextType,
                options: nextOptions,
                correctIndices: nextOptions ? [0] : undefined,
              });
            }}
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface disabled:opacity-60"
          >
            <option value="Single MCQ">Single MCQ</option>
            <option value="Multiple Select">Multiple Select</option>
            <option value="True / False">True / False</option>
            <option value="Short Answer">Short Answer</option>
            <option value="Descriptive">Descriptive</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">Difficulty</span>
          <select
            value={draft.difficulty}
            disabled={isLockedByLiveSession}
            onChange={(e) =>
              setDraft({ ...draft, difficulty: e.target.value as DifficultyLevel })
            }
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface disabled:opacity-60"
          >
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">Subject</span>
          <input
            type="text"
            disabled={isLockedByLiveSession}
            value={draft.subject}
            onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface disabled:opacity-60"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">Marks</span>
          <input
            type="number"
            min={1}
            disabled={isLockedByLiveSession}
            value={draft.marks}
            onChange={(e) =>
              setDraft({ ...draft, marks: Number(e.target.value) || 1 })
            }
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums disabled:opacity-60"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">
            Time Limit (sec)
          </span>
          <input
            type="number"
            min={0}
            placeholder="Auto"
            disabled={isLockedByLiveSession}
            value={draft.timeLimitSeconds ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              const val = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
              setDraft({ ...draft, timeLimitSeconds: val && val > 0 ? val : undefined });
            }}
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums disabled:opacity-60"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="font-label text-xs font-medium text-on-surface">Topic</span>
        <input
          type="text"
          disabled={isLockedByLiveSession}
          value={draft.topic}
          onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
          className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface disabled:opacity-60"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="font-label text-xs font-medium text-on-surface">
          Question Text
        </span>
        <textarea
          rows={3}
          disabled={isLockedByLiveSession}
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface disabled:opacity-60"
        />
      </label>

      {draft.options && draft.options.length > 0 ? (
        <div className="flex flex-col gap-3">
          <span className="font-label text-xs font-medium text-on-surface">
            Answer Options (Select Correct{' '}
            {draft.type === 'Multiple Select' ? 'Answers' : 'Answer'})
          </span>
          {draft.options.map((opt, idx) => {
            const isCorrect = draft.correctIndices?.includes(idx) ?? false;
            return (
              <div key={idx} className="flex items-center gap-3">
                <input
                  type={draft.type === 'Multiple Select' ? 'checkbox' : 'radio'}
                  name="correct-option"
                  checked={isCorrect}
                  onChange={() => toggleCorrectIndex(idx)}
                  aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                  className="text-primary focus:ring-primary border-outline"
                />
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const nextOpts = [...(draft.options ?? [])];
                    nextOpts[idx] = e.target.value;
                    setDraft({ ...draft, options: nextOpts });
                  }}
                  className={`flex-1 px-3.5 py-2 rounded text-sm text-on-surface ${
                    isCorrect
                      ? 'border-2 border-success bg-success-container/20'
                      : 'border border-outline-variant bg-surface-container-lowest'
                  }`}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">
            Grading Rubric / Reference Key
          </span>
          <textarea
            rows={2}
            value={draft.rubric ?? draft.correctAnswerText ?? ''}
            onChange={(e) =>
              setDraft({
                ...draft,
                rubric: e.target.value,
                correctAnswerText: e.target.value,
              })
            }
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="font-label text-xs font-medium text-on-surface">
          Answer Explanation (Shown after results publish)
        </span>
        <textarea
          rows={2}
          value={draft.explanation ?? ''}
          onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
          className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
        />
      </label>
    </section>
  );
}

function QuestionEditorInner() {
  const searchParams = useSearchParams();
  const examIdParam = searchParams.get('examId') ?? 'exam-cs301';
  const questionIdParam = searchParams.get('questionId');
  const isNewParam = searchParams.get('new') === '1';

  const {
    examinations,
    questions,
    addQuestion,
    updateQuestion,
    deleteQuestion,
    reorderExamQuestions,
  } = usePariksharthi();

  const activeExam =
    examinations.find((e) => e.id === examIdParam) ?? examinations[0];

  const examQuestions = useMemo(() => {
    if (!activeExam) return questions;
    const mapped = activeExam.questionIds
      .map((id) => questions.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q));
    return mapped.length > 0 ? mapped : questions.slice(0, 4);
  }, [activeExam, questions]);

  const [manualSelectedId, setManualSelectedId] = useState<string | null>(null);
  const [newDraftMode, setNewDraftMode] = useState<boolean>(isNewParam);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const selectedId = useMemo(() => {
    if (manualSelectedId && questions.some((q) => q.id === manualSelectedId)) {
      return manualSelectedId;
    }
    if (questionIdParam && questions.some((q) => q.id === questionIdParam)) {
      return questionIdParam;
    }
    return examQuestions.find((q) => q.id === 'q-dsa-4')?.id ?? examQuestions[0]?.id ?? '';
  }, [manualSelectedId, questionIdParam, examQuestions, questions]);

  const activeQuestion =
    questions.find((q) => q.id === selectedId) ?? examQuestions[0] ?? questions[0];

  const totalMarks = examQuestions.reduce((acc, q) => acc + q.marks, 0);

  const newDraftTemplate: Question = useMemo(
    () => ({
      id: `q-new-${activeExam?.id ?? 'bank'}`,
      type: 'Single MCQ',
      difficulty: 'Medium',
      subject: activeExam?.subject ?? 'Data Structures & Algorithms',
      subjectCode: activeExam?.subjectCode ?? 'CS-301',
      topic: 'General',
      marks: 2,
      text: 'Enter your new question prompt here...',
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctIndices: [0],
      explanation: '',
    }),
    [activeExam]
  );

  const isExamLive = activeExam?.status === 'Live';

  const handleAddQuestion = () => {
    if (isExamLive) return;
    const newQ: Question = {
      id: `q-${Date.now()}`,
      type: 'Single MCQ',
      difficulty: 'Medium',
      subject: activeExam?.subject ?? 'Data Structures & Algorithms',
      subjectCode: activeExam?.subjectCode ?? 'CS-301',
      topic: 'General',
      marks: 2,
      text: 'New examination question prompt...',
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctIndices: [0],
      explanation: '',
    };
    addQuestion(newQ, activeExam?.id);
    setNewDraftMode(false);
    setManualSelectedId(newQ.id);
  };

  const handleSave = (draft: Question) => {
    if (isExamLive) return;
    if (newDraftMode) {
      const created: Question = { ...draft, id: `q-${Date.now()}` };
      addQuestion(created, activeExam?.id);
      setNewDraftMode(false);
      setManualSelectedId(created.id);
    } else {
      updateQuestion(draft.id, draft);
    }
    setSavedNotice('Question changes saved to Question Bank.');
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleDelete = (id: string) => {
    if (isExamLive) return;
    const remaining = examQuestions.filter((q) => q.id !== id);
    deleteQuestion(id);
    if (remaining[0]) setManualSelectedId(remaining[0].id);
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    if (!activeExam || isExamLive) return;
    const ids = examQuestions.map((q) => q.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    reorderExamQuestions(activeExam.id, next);
  };

  const currentQuestion = newDraftMode ? newDraftTemplate : activeQuestion;
  const questionNumber = newDraftMode
    ? examQuestions.length + 1
    : Math.max(
        1,
        examQuestions.findIndex((q) => q.id === currentQuestion?.id) + 1
      );

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-label text-xs text-on-surface-variant">
            {activeExam?.title ?? 'Question Bank Editor'}
          </p>
          <h1 className="font-headline text-3xl font-bold text-on-surface mt-1">
            Question Editor
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={isExamLive}
            onClick={handleAddQuestion}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>Add Question</span>
          </button>
        </div>
      </header>

      {savedNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 4 Columns: Reorderable Question List */}
        <aside
          aria-label="Examination Questions"
          className="xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between px-1">
            <h2 className="font-title text-base font-semibold text-on-surface">
              Questions ({examQuestions.length})
            </h2>
            <span className="font-label text-xs text-on-surface-variant tabular-nums">
              Total: {totalMarks} Marks
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {examQuestions.map((q, idx) => {
              const isSelected = !newDraftMode && currentQuestion?.id === q.id;
              return (
                <div
                  key={q.id}
                  onClick={() => {
                    setNewDraftMode(false);
                    setManualSelectedId(q.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setNewDraftMode(false);
                      setManualSelectedId(q.id);
                    }
                  }}
                  className={`p-3.5 rounded flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-2 border-primary bg-primary-container/20'
                      : 'border border-outline-variant bg-surface hover:bg-surface-container-low'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`font-label text-xs font-medium ${
                        isSelected ? 'text-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      Q{idx + 1} · {q.type} · {q.marks} Marks
                      {q.timeLimitSeconds ? ` · ${q.timeLimitSeconds}s` : ''}
                    </p>
                    <p className="font-body text-xs text-on-surface truncate mt-0.5">{q.text}</p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={isExamLive}
                      aria-label={`Move question ${idx + 1} up`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMove(idx, -1);
                      }}
                      className="p-1 rounded hover:bg-surface-container-low text-on-surface-variant disabled:opacity-40"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isExamLive}
                      aria-label={`Move question ${idx + 1} down`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMove(idx, 1);
                      }}
                      className="p-1 rounded hover:bg-surface-container-low text-on-surface-variant disabled:opacity-40"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right 8 Columns: Active Question Form */}
        {currentQuestion && (
          <QuestionFormPanel
            key={newDraftMode ? 'new-draft' : currentQuestion.id}
            initialQuestion={currentQuestion}
            questionNumber={questionNumber}
            isNewDraft={newDraftMode}
            isLockedByLiveSession={isExamLive}
            onSave={handleSave}
            onDelete={handleDelete}
          />
        )}
      </div>
    </main>
  );
}

export default function QuestionEditorPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 p-8 max-w-7xl w-full mx-auto text-sm text-on-surface-variant">
          Loading question editor...
        </main>
      }
    >
      <QuestionEditorInner />
    </Suspense>
  );
}
