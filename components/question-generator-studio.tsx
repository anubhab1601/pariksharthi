'use client';

import React, { useMemo, useState } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  ListChecks,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Eye,
  EyeOff,
} from 'lucide-react';
import { DifficultyLevel, Question } from '@/lib/types';
import {
  OrganisedQuestionDraft,
  SAMPLE_PASTED_QUESTIONS,
  buildChatGptPrompt,
  parsePastedQuestions,
} from '@/lib/question-parser';

interface QuestionGeneratorStudioProps {
  defaultSubject?: string;
  defaultSubjectCode?: string;
  defaultExamTitle?: string;
  pastedText?: string;
  onPastedTextChange?: (next: string) => void;
  drafts?: OrganisedQuestionDraft[];
  onDraftsChange?: (
    updater:
      | OrganisedQuestionDraft[]
      | ((prev: OrganisedQuestionDraft[]) => OrganisedQuestionDraft[])
  ) => void;
  onSyncSelectedToExam?: (questions: Question[]) => void;
}

export function draftsToExamQuestions(
  drafts: OrganisedQuestionDraft[],
  examTitle: string
): Question[] {
  return drafts
    .filter((d) => d.selected && d.text.trim() && d.options.filter((o) => o.trim()).length >= 2)
    .map((d) => {
      const cleanOptions = d.options.map((o) => o.trim()).filter(Boolean);
      const safeCorrect = Math.min(
        Math.max(0, d.correctIndex),
        Math.max(0, cleanOptions.length - 1)
      );
      return {
        id: d.id,
        type: 'Single MCQ',
        difficulty: d.difficulty,
        subject: d.subject,
        subjectCode: d.subjectCode,
        topic: d.topic,
        examTitle: examTitle.trim() || undefined,
        marks: Math.max(1, d.marks || 1),
        text: d.text.trim(),
        options: cleanOptions,
        correctIndices: [safeCorrect],
        explanation: d.explanation.trim() || undefined,
      };
    });
}

export function QuestionGeneratorStudio({
  defaultSubject = 'Computer Networks',
  defaultSubjectCode = 'CN',
  defaultExamTitle = '',
  pastedText: controlledPastedText,
  onPastedTextChange,
  drafts: controlledDrafts,
  onDraftsChange,
  onSyncSelectedToExam,
}: QuestionGeneratorStudioProps) {
  // Compact prompt parameters
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'Mixed'>('Medium');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  // Local fallbacks if rendered standalone
  const [localPastedText, setLocalPastedText] = useState('');
  const [localDrafts, setLocalDrafts] = useState<OrganisedQuestionDraft[]>([]);

  const pastedText = controlledPastedText ?? localPastedText;
  const setPastedText = (val: string) => {
    if (onPastedTextChange) onPastedTextChange(val);
    else setLocalPastedText(val);
  };

  const drafts = controlledDrafts ?? localDrafts;
  const setDrafts = (
    updater:
      | OrganisedQuestionDraft[]
      | ((prev: OrganisedQuestionDraft[]) => OrganisedQuestionDraft[])
  ) => {
    if (onDraftsChange) onDraftsChange(updater);
    else setLocalDrafts(updater);
  };

  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const generatedPrompt = useMemo(
    () =>
      buildChatGptPrompt({
        subject: defaultSubject,
        topic,
        count,
        difficulty,
      }),
    [defaultSubject, topic, count, difficulty]
  );

  const resolvedDifficulty: DifficultyLevel =
    difficulty === 'Mixed' ? 'Medium' : difficulty;

  const selectedDrafts = drafts.filter((d) => d.selected);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2400);
    } catch {
      const area = document.createElement('textarea');
      area.value = generatedPrompt;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2400);
    }
  };

  const handleOrganise = () => {
    setSavedNotice(null);
    const result = parsePastedQuestions(pastedText, {
      subject: defaultSubject,
      subjectCode: defaultSubjectCode,
      topic: topic.trim() || defaultSubject,
      difficulty: resolvedDifficulty,
      defaultMarks: 2,
    });
    setParseWarnings(result.warnings);
    if (result.questions.length > 0) {
      setDrafts(result.questions);
      onSyncSelectedToExam?.(draftsToExamQuestions(result.questions, defaultExamTitle));
      const firstFlagged = result.questions.find((q) => q.needsAttention);
      setEditingId(firstFlagged ? firstFlagged.id : null);
    }
  };

  const handleAddBlankQuestion = () => {
    const newDraft: OrganisedQuestionDraft = {
      id: `org-man-${Date.now()}`,
      selected: true,
      text: '',
      options: ['', '', '', ''],
      correctIndex: 0,
      marks: 2,
      difficulty: resolvedDifficulty,
      subject: defaultSubject,
      subjectCode: defaultSubjectCode,
      topic: topic.trim() || defaultSubject,
      explanation: '',
    };
    setDrafts((prev) => [...prev, newDraft]);
    setEditingId(newDraft.id);
    setSavedNotice(null);
  };

  const updateDraft = (id: string, patch: Partial<OrganisedQuestionDraft>) => {
    setDrafts((prev) => {
      const next = prev.map((d) => (d.id === id ? { ...d, ...patch } : d));
      onSyncSelectedToExam?.(draftsToExamQuestions(next, defaultExamTitle));
      return next;
    });
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => {
      const next = prev.filter((d) => d.id !== id);
      onSyncSelectedToExam?.(draftsToExamQuestions(next, defaultExamTitle));
      return next;
    });
    if (editingId === id) setEditingId(null);
  };

  const toggleAllSelected = (nextVal: boolean) => {
    setDrafts((prev) => {
      const next = prev.map((d) => ({ ...d, selected: nextVal }));
      onSyncSelectedToExam?.(draftsToExamQuestions(next, defaultExamTitle));
      return next;
    });
  };

  const handleConfirmAddToExam = () => {
    const built = draftsToExamQuestions(drafts, defaultExamTitle);
    if (built.length === 0) {
      setParseWarnings([
        'Select at least one valid question with a stem and at least 2 options.',
      ]);
      return;
    }
    onSyncSelectedToExam?.(built);
    setParseWarnings([]);
    setSavedNotice(`${built.length} question(s) ready in this examination.`);
    window.setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Compact Step 1: Prompt Utility Strip (Hides prompt wall by default) */}
      <section
        aria-label="Step 1: Copy Prompt for ChatGPT"
        className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-primary text-on-primary text-[11px] font-bold inline-flex items-center justify-center shrink-0">
              1
            </span>
            <h3 className="font-title text-sm font-semibold text-on-surface">
              Copy Prompt for ChatGPT
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPromptPreview((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface-variant hover:text-on-surface"
            >
              {showPromptPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPromptPreview ? 'Hide Prompt' : 'Preview'}</span>
            </button>
            <a
              href="https://chatgpt.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-primary"
            >
              <span>Open ChatGPT</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded font-label text-xs font-semibold transition-colors ${
                copiedPrompt
                  ? 'bg-success text-on-success'
                  : 'bg-primary text-on-primary hover:opacity-95'
              }`}
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Prompt Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy Prompt</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <label className="sm:col-span-6 flex flex-col gap-1">
            <span className="font-label text-[11px] text-on-surface-variant">
              Topic / Chapter (Optional)
            </span>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={`e.g. ${defaultSubject} — Unit 1`}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
          <label className="sm:col-span-3 flex flex-col gap-1">
            <span className="font-label text-[11px] text-on-surface-variant">Questions</span>
            <input
              type="number"
              min={1}
              max={100}
              value={count}
              onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 10))}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs text-on-surface tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
          <label className="sm:col-span-3 flex flex-col gap-1">
            <span className="font-label text-[11px] text-on-surface-variant">Difficulty</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel | 'Mixed')}
              className="px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
              <option value="Mixed">Mixed</option>
            </select>
          </label>
        </div>

        {showPromptPreview && (
          <textarea
            readOnly
            rows={7}
            value={generatedPrompt}
            aria-label="Generated ChatGPT prompt"
            className="w-full px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest font-mono text-[11px] leading-relaxed text-on-surface-variant focus:outline-none"
          />
        )}
      </section>

      {/* Primary Step 2: Paste ChatGPT Output & Organise */}
      <section
        aria-label="Step 2: Paste Response and Organise"
        className="bg-surface border border-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-primary text-on-primary text-[11px] font-bold inline-flex items-center justify-center shrink-0">
              2
            </span>
            <h3 className="font-title text-sm font-semibold text-on-surface">
              Paste Response &amp; Organise
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPastedText(SAMPLE_PASTED_QUESTIONS);
                setParseWarnings([]);
              }}
              className="px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-[11px] font-medium text-on-surface hover:bg-surface-container-low"
            >
              Load Sample
            </button>
            {pastedText && (
              <button
                type="button"
                onClick={() => {
                  setPastedText('');
                  setParseWarnings([]);
                }}
                className="px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-[11px] font-medium text-on-surface-variant hover:text-on-surface"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <textarea
          rows={11}
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
          aria-label="Paste ChatGPT question output here"
          placeholder={`Paste ChatGPT response here...\n\nques1: Question text?\noptions:\na) Option A\nb) Option B\nc) Option C\nd) Option D\ncorrect option : b`}
          className="w-full px-3.5 py-3 rounded border border-outline-variant bg-surface-container-lowest font-mono text-xs leading-relaxed text-on-surface placeholder:text-outline focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none resize-y"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleOrganise}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95"
          >
            <ListChecks className="w-4 h-4" aria-hidden="true" />
            <span>Organise Questions for Review</span>
          </button>
        </div>
      </section>

      {parseWarnings.length > 0 && (
        <div
          role="alert"
          className="bg-warning-container border border-warning/30 rounded p-3 flex items-start gap-2 text-xs text-on-warning-container"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            {parseWarnings.map((w, idx) => (
              <span key={idx}>{w}</span>
            ))}
          </div>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="bg-success-container border border-success/30 rounded p-3 flex items-center gap-2 text-xs text-on-success-container font-medium"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Step 3: Organised Questions List */}
      <section aria-label="Step 3: Review, Edit, and Add Questions" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-primary text-on-primary text-[11px] font-bold inline-flex items-center justify-center shrink-0">
              3
            </span>
            <h3 className="font-title text-sm font-semibold text-on-surface">
              Review, Edit &amp; Add Questions
            </h3>
            {drafts.length > 0 && (
              <span className="font-label text-xs text-on-surface-variant tabular-nums">
                ({selectedDrafts.length} of {drafts.length} selected)
              </span>
            )}
          </div>
        </div>

        {drafts.length === 0 ? (
          <div className="border border-dashed border-outline-variant rounded-md p-6 text-center flex flex-col items-center gap-1.5 bg-surface/60">
            <FileText className="w-5 h-5 text-on-surface-variant" aria-hidden="true" />
            <p className="font-title text-sm font-medium text-on-surface">
              No questions organised yet
            </p>
            <p className="font-body text-xs text-on-surface-variant">
              Paste your ChatGPT response above and click Organise, or add a question below.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {drafts.map((draft, idx) => {
              const isEditing = editingId === draft.id;

              return (
                <article
                  key={draft.id}
                  className={`rounded-md border p-4 flex flex-col gap-3 transition-colors ${
                    draft.needsAttention
                      ? 'border-warning bg-warning-container/15'
                      : draft.selected
                      ? 'border-outline-variant bg-surface-container-lowest'
                      : 'border-outline-variant bg-surface opacity-70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={() =>
                          updateDraft(draft.id, { selected: !draft.selected })
                        }
                        aria-label={`Select question ${idx + 1}`}
                        className="rounded text-primary focus:ring-primary border-outline"
                      />
                      <span className="font-title text-sm font-semibold text-on-surface tabular-nums">
                        Q{idx + 1}
                      </span>
                      <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                        {draft.marks} Marks
                      </span>
                      {draft.needsAttention && (
                        <span className="px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-[11px] font-medium">
                          Verify Key
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(isEditing ? null : draft.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface hover:bg-surface-container-low"
                      >
                        <Edit3 className="w-3 h-3" aria-hidden="true" />
                        <span>{isEditing ? 'Done' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeDraft(draft.id)}
                        aria-label={`Remove question ${idx + 1}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-error hover:bg-error-container"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>

                  {draft.attentionReason && (
                    <p className="text-xs text-on-warning-container font-medium">
                      {draft.attentionReason}
                    </p>
                  )}

                  {isEditing ? (
                    <div className="flex flex-col gap-3 pt-1">
                      <textarea
                        rows={2}
                        value={draft.text}
                        placeholder="Enter question text..."
                        onChange={(e) =>
                          updateDraft(draft.id, {
                            text: e.target.value,
                            needsAttention: false,
                            attentionReason: undefined,
                          })
                        }
                        className="w-full px-3 py-2 rounded border border-outline-variant bg-surface text-sm text-on-surface focus:border-primary focus:outline-none"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {draft.options.map((opt, optIdx) => {
                          const letter = String.fromCharCode(65 + optIdx);
                          return (
                            <div key={optIdx} className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`org-correct-${draft.id}`}
                                checked={draft.correctIndex === optIdx}
                                onChange={() =>
                                  updateDraft(draft.id, {
                                    correctIndex: optIdx,
                                    needsAttention: false,
                                    attentionReason: undefined,
                                  })
                                }
                                aria-label={`Mark option ${letter} correct`}
                              />
                              <span className="font-mono text-xs font-semibold text-on-surface-variant w-5">
                                {letter})
                              </span>
                              <input
                                type="text"
                                value={opt}
                                placeholder={`Option ${letter}`}
                                onChange={(e) => {
                                  const nextOpts = [...draft.options];
                                  nextOpts[optIdx] = e.target.value;
                                  updateDraft(draft.id, { options: nextOpts });
                                }}
                                className="flex-1 px-2.5 py-1.5 rounded border border-outline-variant bg-surface text-xs text-on-surface"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-on-surface-variant">
                            Marks
                          </span>
                          <input
                            type="number"
                            min={1}
                            value={draft.marks}
                            onChange={(e) =>
                              updateDraft(draft.id, {
                                marks: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="px-2.5 py-1.5 rounded border border-outline-variant bg-surface text-xs tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-on-surface-variant">
                            Difficulty
                          </span>
                          <select
                            value={draft.difficulty}
                            onChange={(e) =>
                              updateDraft(draft.id, {
                                difficulty: e.target.value as DifficultyLevel,
                              })
                            }
                            className="px-2.5 py-1.5 rounded border border-outline-variant bg-surface text-xs"
                          >
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                          </select>
                        </label>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="font-body text-sm text-on-surface font-medium">
                        {draft.text || '(Untitled question — click Edit)'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {draft.options.map((opt, optIdx) => {
                          const isKey = optIdx === draft.correctIndex;
                          const letter = String.fromCharCode(65 + optIdx);
                          return (
                            <button
                              key={`${draft.id}-opt-${optIdx}`}
                              type="button"
                              onClick={() =>
                                updateDraft(draft.id, {
                                  correctIndex: optIdx,
                                  needsAttention: false,
                                  attentionReason: undefined,
                                })
                              }
                              title="Click to mark as correct option"
                              className={`text-left px-3 py-2 rounded border transition-colors ${
                                isKey
                                  ? 'border-success bg-success-container/30 text-on-surface font-medium'
                                  : 'border-outline-variant bg-surface text-on-surface-variant hover:border-primary'
                              }`}
                            >
                              <span className="font-mono font-semibold mr-1.5">{letter})</span>
                              <span>{opt || '(Empty)'}</span>
                              {isKey && (
                                <span className="ml-1.5 text-[11px] text-success font-semibold">
                                  · Answer
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Bulk & Add Controls Placed Cleanly BELOW the Questions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-outline-variant">
          <div className="flex flex-wrap items-center gap-2">
            {drafts.length > 0 && (
              <button
                type="button"
                onClick={() => toggleAllSelected(selectedDrafts.length !== drafts.length)}
                className="px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface hover:bg-surface-container-low"
              >
                {selectedDrafts.length === drafts.length ? 'Deselect All' : 'Select All'}
              </button>
            )}
            <button
              type="button"
              onClick={handleAddBlankQuestion}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Question</span>
            </button>
          </div>

          {drafts.length > 0 &&
            (onSyncSelectedToExam ? (
              <button
                type="button"
                disabled={selectedDrafts.length === 0}
                onClick={handleConfirmAddToExam}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-primary text-on-primary text-xs font-semibold hover:opacity-95 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Selected ({selectedDrafts.length}) to Exam</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {selectedDrafts.length > 0
                    ? `${selectedDrafts.length} selected · auto-included in this exam`
                    : 'Select at least 1 question to include'}
                </span>
              </span>
            ))}
        </div>
      </section>
    </div>
  );
}
