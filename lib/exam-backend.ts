import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveQuestionTimings } from './timing';
import {
  extractRegNoFromStudentEmail,
  isGenericRollPlaceholder,
  isNamePlaceholderOrRegNo,
  resolveCandidateDisplay,
} from './candidate-label';
import { findStudentIdentityFromAccount } from './auth-backend';
import {
  AntiCheatViolationType,
  ClassroomSessionStatus,
  Examination,
  ExamSubmissionReceipt,
  LiveSessionStudent,
  PublicAttemptQuestion,
  PublicClassroomSession,
  PublicStudentAttempt,
  Question,
  StudentExamResult,
  StudentHistoryRecord,
  StudentPublishedResultItem,
} from './types';

interface StoredQRTokenRecord {
  tokenHash: string;
  sessionId: string;
  examId: string;
  issuedAt: number;
  expiresAt: number;
  consumed: boolean;
  consumedByStudentId?: string;
}

interface AttemptQuestionSnapshot {
  id: string;
  orderNumber: number;
  type: Question['type'];
  topic: string;
  marks: number;
  timeLimitSeconds: number;
  text: string;
  options: string[];
  /** Maps displayed option index -> original option index */
  optionPermutation: number[];
  /** Correct indices in ORIGINAL option index space (strictly server-side) */
  correctOriginalIndices: number[];
  explanation?: string;
}

interface StoredStudentAttempt {
  id: string;
  sessionId: string;
  examId: string;
  examTitle: string;
  subjectCode: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  status: 'waiting' | 'in_progress' | 'submitted';
  orderedQuestions: AttemptQuestionSnapshot[];
  currentQuestionIndex: number;
  lockedQuestionIndices: number[];
  /** Keyed by questionId -> selected DISPLAY option indices */
  answersByQuestionId: Record<string, number[]>;
  startedAt: number;
  lastSeenAt: number;
  submittedAtMs?: number;
  examDeadline: number;
  questionStartedAt: number;
  questionDeadline: number;
  violationsCount: number;
  maxTabWarnings: number;
  requireFullscreen: boolean;
  detectOverlayBlur: boolean;
  blockCopySelection: boolean;
  showStudentWatermark: boolean;
  autoSubmitOnMaxWarnings: boolean;
  autoSubmittedReason?: string;
  lastTeacherWarning?: string;
  events: LiveSessionStudent['events'];
  negativeMarking: boolean;
  negativeMarksValue: number;
  oneQuestionAtATime: boolean;
  disableBackwardNavigation: boolean;
  autoAdvanceOnQuestionTimeout: boolean;
  totalMarks: number;
  passingMarks: number;
  receipt?: ExamSubmissionReceipt;
  result?: StudentExamResult;
}

interface StoredClassroomSession {
  id: string;
  exam: Examination;
  questions: Question[];
  perQuestionSeconds: Record<string, number>;
  teacherName: string;
  teacherEmail?: string;
  status: ClassroomSessionStatus;
  createdAt: number;
  liveStartedAt: number | null;
  durationEndAt: number | null;
  attemptIds: string[];
  activityLogs: Array<{ id: string; timestamp: number; message: string }>;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

interface BackendState {
  hmacSecret: Buffer;
  exams: Map<string, Examination>;
  questions: Map<string, Question>;
  sessions: Map<string, StoredClassroomSession>;
  activeSessionByExamId: Map<string, string>;
  qrTokens: Map<string, StoredQRTokenRecord>;
  attempts: Map<string, StoredStudentAttempt>;
  joinRateLimits: Map<string, RateBucket>;
  loadedMtimeMs: number;
}

interface PersistedExamBackendData {
  exams: Array<[string, Examination]>;
  questions: Array<[string, Question]>;
  sessions: Array<[string, StoredClassroomSession]>;
  activeSessionByExamId: Array<[string, string]>;
  qrTokens: Array<[string, StoredQRTokenRecord]>;
  attempts: Array<[string, StoredStudentAttempt]>;
}

declare global {
  var __pariksharthiBackendState: BackendState | undefined;
}

function getSecret(): Buffer {
  const configured =
    process.env.QR_TOKEN_SECRET?.trim() || process.env.AUTH_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  const seed = [
    process.env.APP_ID?.trim() || '',
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || 'pariksharthi',
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || '',
    'pariksharthi-cgu-qr-hmac-v1',
  ].join(':');
  return crypto.createHash('sha256').update(seed).digest();
}

function getExamStoreFilePath(): string {
  const baseDir = path.resolve(process.cwd(), '.pariksharthi-data');
  const fileName = process.env.EXAM_STORE_FILENAME?.trim()
    ? path.basename(process.env.EXAM_STORE_FILENAME.trim())
    : 'exam-backend.json';
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return path.join(baseDir, 'exam-backend.json');
  }
  return resolved;
}

function getLegacyTmpExamStorePath(): string {
  const baseDir = path.resolve(os.tmpdir());
  const fileName = process.env.EXAM_STORE_FILENAME?.trim()
    ? `pariksharthi-exam-${path.basename(process.env.EXAM_STORE_FILENAME.trim())}`
    : 'pariksharthi-cgu-exam-backend.json';
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return path.join(baseDir, 'pariksharthi-cgu-exam-backend.json');
  }
  return resolved;
}

function writeAtomicExamJson(filePath: string, serialized: string): number {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return fs.statSync(filePath).mtimeMs;
}

function loadParsedExamData(state: BackendState, raw: string): boolean {
  if (!raw.trim()) return false;
  const parsed = JSON.parse(raw) as Partial<PersistedExamBackendData>;
  state.exams = new Map(Array.isArray(parsed.exams) ? parsed.exams : []);
  state.questions = new Map(Array.isArray(parsed.questions) ? parsed.questions : []);
  state.sessions = new Map(Array.isArray(parsed.sessions) ? parsed.sessions : []);
  state.activeSessionByExamId = new Map(
    Array.isArray(parsed.activeSessionByExamId) ? parsed.activeSessionByExamId : []
  );
  state.qrTokens = new Map(Array.isArray(parsed.qrTokens) ? parsed.qrTokens : []);
  state.attempts = new Map(Array.isArray(parsed.attempts) ? parsed.attempts : []);
  return true;
}

function persistBackendState(state: BackendState): void {
  const payload: PersistedExamBackendData = {
    exams: Array.from(state.exams.entries()),
    questions: Array.from(state.questions.entries()),
    sessions: Array.from(state.sessions.entries()),
    activeSessionByExamId: Array.from(state.activeSessionByExamId.entries()),
    qrTokens: Array.from(state.qrTokens.entries()),
    attempts: Array.from(state.attempts.entries()),
  };
  const serialized = JSON.stringify(payload);

  try {
    const filePath = getExamStoreFilePath();
    state.loadedMtimeMs = writeAtomicExamJson(filePath, serialized);
  } catch {
    // Keep operating in memory even if workspace path is read-only
  }

  try {
    const tmpPath = getLegacyTmpExamStorePath();
    writeAtomicExamJson(tmpPath, serialized);
  } catch {
    // Ignore tmp mirror errors
  }
}

function syncBackendStateFromDisk(state: BackendState): void {
  try {
    const filePath = getExamStoreFilePath();
    if (!fs.existsSync(filePath)) {
      const tmpPath = getLegacyTmpExamStorePath();
      if (fs.existsSync(tmpPath)) {
        const tmpRaw = fs.readFileSync(tmpPath, 'utf8');
        if (loadParsedExamData(state, tmpRaw)) {
          persistBackendState(state);
        }
      }
      return;
    }
    const stat = fs.statSync(filePath);
    if (stat.mtimeMs === state.loadedMtimeMs) return;

    const raw = fs.readFileSync(filePath, 'utf8');
    if (loadParsedExamData(state, raw)) {
      state.loadedMtimeMs = stat.mtimeMs;
    }
  } catch {
    // Ignore malformed disk file and keep current state
  }
}

function initBackend(): BackendState {
  if (!globalThis.__pariksharthiBackendState) {
    const state: BackendState = {
      hmacSecret: getSecret(),
      exams: new Map<string, Examination>(),
      questions: new Map<string, Question>(),
      sessions: new Map<string, StoredClassroomSession>(),
      activeSessionByExamId: new Map<string, string>(),
      qrTokens: new Map<string, StoredQRTokenRecord>(),
      attempts: new Map<string, StoredStudentAttempt>(),
      joinRateLimits: new Map<string, RateBucket>(),
      loadedMtimeMs: -1,
    };
    syncBackendStateFromDisk(state);
    globalThis.__pariksharthiBackendState = state;
  } else {
    syncBackendStateFromDisk(globalThis.__pariksharthiBackendState);
  }
  return globalThis.__pariksharthiBackendState;
}

export function resetExamBackendForTests(): void {
  globalThis.__pariksharthiBackendState = undefined;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function shuffleIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function extractQRToken(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (trimmed.includes('token=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://local.host/${trimmed.replace(/^\/+/, '')}`);
      const tok = parsed.searchParams.get('token');
      if (tok) return tok.trim();
    } catch {
      const match = trimmed.match(/[?&]token=([^&#]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]).trim();
    }
  }
  return trimmed;
}

function evaluateSessionAutoRelease(
  session: StoredClassroomSession,
  now: number
): void {
  const state = initBackend();
  let mutated = false;

  // Auto-close live session once shared durationEndAt has elapsed
  if (
    session.status === 'Live' &&
    session.durationEndAt !== null &&
    now >= session.durationEndAt
  ) {
    session.status = 'Closed';
    session.exam = { ...session.exam, status: 'Completed' };
    state.exams.set(session.exam.id, session.exam);
    for (const rec of state.qrTokens.values()) {
      if (rec.sessionId === session.id && rec.expiresAt > now) {
        rec.expiresAt = now - 1;
      }
    }
    for (const aId of session.attemptIds) {
      const attempt = state.attempts.get(aId);
      if (!attempt || attempt.status === 'submitted') continue;
      attempt.autoSubmittedReason = 'Examination time elapsed.';
      finalizeAndGradeAttempt(attempt, session, session.durationEndAt);
    }
    session.activityLogs.unshift({
      id: `log-autoclose-${now}-${session.id}`,
      timestamp: now,
      message: `Examination time ended automatically for ${session.exam.title}.`,
    });
    mutated = true;
  }

  if (session.exam.resultsPublished) {
    if (mutated) persistBackendState(state);
    return;
  }
  if (!session.exam.autoReleaseResultsOnEnd) {
    if (mutated) persistBackendState(state);
    return;
  }

  const durationElapsed = session.durationEndAt !== null && now >= session.durationEndAt;
  const allSubmittedAndClosed = session.status === 'Closed';
  if (durationElapsed || allSubmittedAndClosed) {
    session.exam = { ...session.exam, resultsPublished: true };
    state.exams.set(session.exam.id, session.exam);
    for (const aId of session.attemptIds) {
      const attempt = state.attempts.get(aId);
      if (attempt?.result) {
        attempt.result.resultsPublished = true;
      }
    }
    session.activityLogs.unshift({
      id: `log-autorel-${now}-${session.id}`,
      timestamp: now,
      message: `Results auto-released to students upon completion of ${session.exam.title}.`,
    });
    mutated = true;
  }

  if (mutated) {
    persistBackendState(state);
  }
}

function getAttemptLiveStatus(
  attempt: StoredStudentAttempt,
  now: number
): LiveSessionStudent['status'] {
  if (attempt.status === 'submitted') return 'Submitted';
  if (attempt.status === 'waiting') {
    if (now - attempt.lastSeenAt > 45_000) return 'Disconnected';
    return 'Waiting';
  }
  if (now - attempt.lastSeenAt > 45_000) return 'Disconnected';
  if (attempt.violationsCount > 0) return 'Requires Attention';
  return 'In Progress';
}

function toPublicSession(session: StoredClassroomSession): PublicClassroomSession {
  const state = initBackend();
  const now = Date.now();
  evaluateSessionAutoRelease(session, now);

  let waitingCount = 0;
  let submittedCount = 0;
  let flaggedCount = 0;
  let inProgressCount = 0;
  let disconnectedCount = 0;

  for (const aId of session.attemptIds) {
    const a = state.attempts.get(aId);
    if (!a) continue;
    syncAttemptTimersInternal(a, session, now);
    const liveStatus = getAttemptLiveStatus(a, now);
    if (liveStatus === 'Waiting') {
      waitingCount += 1;
    } else if (liveStatus === 'Submitted') {
      submittedCount += 1;
    } else if (liveStatus === 'Disconnected') {
      disconnectedCount += 1;
    } else if (liveStatus === 'Requires Attention') {
      flaggedCount += 1;
      inProgressCount += 1;
    } else {
      inProgressCount += 1;
    }
    if (liveStatus === 'Submitted' && a.violationsCount > 0) {
      flaggedCount += 1;
    }
  }

  return {
    id: session.id,
    examId: session.exam.id,
    examTitle: session.exam.title,
    subject: session.exam.subject,
    subjectCode: session.exam.subjectCode,
    courseClass: session.exam.courseClass,
    teacherName: session.teacherName,
    teacherEmail: session.teacherEmail,
    durationMinutes: session.exam.durationMinutes,
    totalMarks: session.exam.totalMarks,
    passingMarks: session.exam.passingMarks,
    questionCount: session.questions.length,
    status: session.status,
    createdAt: session.createdAt,
    serverNow: now,
    liveStartedAt: session.liveStartedAt,
    durationEndAt: session.durationEndAt,
    joinedCount: session.attemptIds.length,
    waitingCount,
    inProgressCount,
    flaggedCount,
    submittedCount,
    disconnectedCount,
    negativeMarking: session.exam.negativeMarking,
    negativeMarksValue: session.exam.negativeMarksValue,
    oneQuestionAtATime: session.exam.oneQuestionAtATime ?? true,
    disableBackwardNavigation: session.exam.disableBackwardNavigation ?? true,
    autoAdvanceOnQuestionTimeout: session.exam.autoAdvanceOnQuestionTimeout ?? true,
    autoReleaseResultsOnEnd: session.exam.autoReleaseResultsOnEnd ?? false,
    resultsPublished: session.exam.resultsPublished,
  };
}

function resolveAttemptIdentity(attempt: {
  studentId?: string;
  studentName?: string;
  rollNo?: string;
}) {
  let rawName = attempt.studentName;
  let rawRoll = attempt.rollNo;
  if (
    isNamePlaceholderOrRegNo(rawName, rawRoll) ||
    isGenericRollPlaceholder(rawRoll)
  ) {
    const account = findStudentIdentityFromAccount({
      studentId: attempt.studentId,
      rollNo: rawRoll,
    });
    if (account?.name) rawName = account.name;
    if (account?.registrationNumber && (!rawRoll || isGenericRollPlaceholder(rawRoll))) {
      rawRoll = account.registrationNumber;
    }
  }
  return resolveCandidateDisplay(rawName, rawRoll);
}

export function listClassroomSessions(options?: {
  teacherEmail?: string;
  includeAll?: boolean;
}): PublicClassroomSession[] {
  const state = initBackend();
  const normalizedTeacher = options?.teacherEmail?.trim().toLowerCase() ?? '';
  return Array.from(state.sessions.values())
    .filter((session) => {
      if (options?.includeAll) return true;
      if (!normalizedTeacher) return false;
      return (session.teacherEmail || '').trim().toLowerCase() === normalizedTeacher;
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toPublicSession);
}

export function getClassroomSessionDetails(sessionId: string): {
  session: PublicClassroomSession;
  liveStudents: LiveSessionStudent[];
  results: StudentExamResult[];
  activityLogs: Array<{ id: string; timestamp: number; message: string }>;
} | null {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return null;

  const now = Date.now();
  evaluateSessionAutoRelease(session, now);

  const liveStudents: LiveSessionStudent[] = [];
  const results: StudentExamResult[] = [];

  for (const aId of session.attemptIds) {
    const attempt = state.attempts.get(aId);
    if (!attempt) continue;
    syncAttemptTimersInternal(attempt, session, now);

    const answeredCount = Object.values(attempt.answersByQuestionId).filter(
      (sel) => sel.length > 0
    ).length;

    const liveStatus = getAttemptLiveStatus(attempt, now);
    const identity = resolveAttemptIdentity(attempt);
    const resolvedRoll = identity.regNo || attempt.rollNo;

    liveStudents.push({
      studentId: attempt.studentId,
      attemptId: attempt.id,
      name: identity.displayName,
      rollNo: resolvedRoll,
      status: liveStatus,
      lastActivity:
        attempt.status === 'submitted'
          ? 'Submitted'
          : attempt.status === 'waiting'
          ? 'In Waiting Room'
          : liveStatus === 'Disconnected'
          ? 'No heartbeat'
          : `Q${attempt.currentQuestionIndex + 1}`,
      answeredCount,
      totalQuestions: attempt.orderedQuestions.length,
      violationsCount: attempt.violationsCount,
      maxTabWarnings: attempt.maxTabWarnings,
      events: attempt.events,
      lastReminderSent: attempt.lastTeacherWarning,
    });

    if (attempt.result) {
      results.push({
        ...attempt.result,
        studentName: identity.displayName,
        rollNo: resolvedRoll,
        examTitle: attempt.examTitle || session.exam.title,
        subject: session.exam.subject,
        subjectCode: session.exam.subjectCode,
        courseClass: session.exam.courseClass,
        sessionId: session.id,
        resultsPublished: session.exam.resultsPublished,
        reviewerName: session.teacherName,
      });
    }
  }

  return {
    session: toPublicSession(session),
    liveStudents,
    results,
    activityLogs: session.activityLogs.slice(0, 20),
  };
}

export function createOrStartClassroomSession(input: {
  exam?: Examination;
  questions?: Question[];
  examId?: string;
  teacherName?: string;
  teacherEmail?: string;
  status?: ClassroomSessionStatus;
}): { session?: PublicClassroomSession; error?: string } {
  const state = initBackend();

  let exam = input.exam;
  if (exam) {
    state.exams.set(exam.id, exam);
  } else if (input.examId) {
    exam = state.exams.get(input.examId);
  }

  if (!exam) {
    return { error: 'Examination could not be found.' };
  }

  if (input.questions?.length) {
    for (const q of input.questions) {
      state.questions.set(q.id, q);
    }
  }

  const resolvedQuestions = exam.questionIds
    .map((id) => input.questions?.find((q) => q.id === id) ?? state.questions.get(id))
    .filter((q): q is Question => Boolean(q));

  if (resolvedQuestions.length === 0) {
    return { error: 'Add at least one question before publishing a classroom QR session.' };
  }

  const mcqQuestions = resolvedQuestions.filter(
    (q) => q.options && q.options.length > 0
  );
  for (const q of mcqQuestions) {
    if (!q.options || q.options.length < 2) {
      return { error: `Question "${q.text.slice(0, 48)}" must have at least 2 answer options.` };
    }
    if (!q.correctIndices || q.correctIndices.length === 0) {
      return { error: `Question "${q.text.slice(0, 48)}" is missing a marked correct answer.` };
    }
  }

  const timingCheck = resolveQuestionTimings(resolvedQuestions, exam.durationMinutes);
  if (!timingCheck.valid) {
    return { error: timingCheck.error ?? 'Invalid question timing configuration.' };
  }

  const existingId = state.activeSessionByExamId.get(exam.id);
  const existing = existingId ? state.sessions.get(existingId) : undefined;
  if (existing) {
    evaluateSessionAutoRelease(existing, Date.now());
    if (existing.status !== 'Closed') {
      return { session: toPublicSession(existing) };
    }
  }

  const now = Date.now();
  const sessionId = `sess-${exam.id}-${now.toString(36)}`;
  const initialStatus: ClassroomSessionStatus = input.status ?? 'Waiting for Students';
  const durationMs = Math.max(1, exam.durationMinutes) * 60 * 1000;
  const normalizedExam: Examination = {
    ...exam,
    status: 'Live',
    activeSessionId: sessionId,
    oneQuestionAtATime: exam.oneQuestionAtATime ?? true,
    disableBackwardNavigation: exam.disableBackwardNavigation ?? true,
    autoAdvanceOnQuestionTimeout: exam.autoAdvanceOnQuestionTimeout ?? true,
    autoReleaseResultsOnEnd: exam.autoReleaseResultsOnEnd ?? false,
  };

  const session: StoredClassroomSession = {
    id: sessionId,
    exam: normalizedExam,
    questions: resolvedQuestions,
    perQuestionSeconds: timingCheck.perQuestionSeconds,
    teacherName: input.teacherName?.trim() || 'Faculty',
    teacherEmail: input.teacherEmail?.trim().toLowerCase() || undefined,
    status: initialStatus,
    createdAt: now,
    liveStartedAt: initialStatus === 'Live' ? now : null,
    durationEndAt: initialStatus === 'Live' ? now + durationMs : null,
    attemptIds: [],
    activityLogs: [
      {
        id: `log-${now}`,
        timestamp: now,
        message:
          initialStatus === 'Waiting for Students'
            ? `Opened classroom QR in Waiting Mode for ${normalizedExam.title}.`
            : `Published classroom session for ${normalizedExam.title}.`,
      },
    ],
  };

  state.sessions.set(sessionId, session);
  state.activeSessionByExamId.set(exam.id, sessionId);
  state.exams.set(exam.id, normalizedExam);
  persistBackendState(state);

  return { session: toPublicSession(session) };
}

export function updateClassroomSessionStatus(
  sessionId: string,
  nextStatus: ClassroomSessionStatus
): { session?: PublicClassroomSession; error?: string } {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return { error: 'Classroom session not found.' };

  const now = Date.now();
  const durationMs = Math.max(1, session.exam.durationMinutes) * 60 * 1000;
  session.status = nextStatus;

  if (nextStatus === 'Waiting for Students') {
    // Pause start: clear shared timer until faculty clicks Start Live, and hold unstarted attempts in waiting room
    session.liveStartedAt = null;
    session.durationEndAt = null;
    session.exam = { ...session.exam, status: 'Live' };
    state.exams.set(session.exam.id, session.exam);

    for (const aId of session.attemptIds) {
      const attempt = state.attempts.get(aId);
      if (!attempt || attempt.status === 'submitted') continue;
      const hasAnyAnswer = Object.values(attempt.answersByQuestionId).some(
        (sel) => sel.length > 0
      );
      if (!hasAnyAnswer && attempt.currentQuestionIndex === 0) {
        attempt.status = 'waiting';
        attempt.examDeadline = 0;
        attempt.questionDeadline = 0;
      }
    }

    session.activityLogs.unshift({
      id: `log-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      message: 'Session switched to Waiting Mode. Students can join, and the exam timer will begin on Start Live.',
    });
  } else if (nextStatus === 'Live') {
    // Start Live: set ONE synchronized end time for all students starting right now
    const sharedEndAt = now + durationMs;
    session.liveStartedAt = now;
    session.durationEndAt = sharedEndAt;
    session.exam = { ...session.exam, status: 'Live' };
    state.exams.set(session.exam.id, session.exam);

    let releasedCount = 0;
    for (const aId of session.attemptIds) {
      const attempt = state.attempts.get(aId);
      if (!attempt || attempt.status === 'submitted') continue;
      const firstQMs = (attempt.orderedQuestions[attempt.currentQuestionIndex]?.timeLimitSeconds ?? 60) * 1000;
      if (attempt.status === 'waiting') {
        attempt.status = 'in_progress';
        attempt.startedAt = now;
        attempt.lastSeenAt = now;
        attempt.examDeadline = sharedEndAt;
        attempt.questionStartedAt = now;
        attempt.questionDeadline = Math.min(sharedEndAt, now + firstQMs);
        releasedCount += 1;
      } else {
        attempt.examDeadline = sharedEndAt;
        attempt.questionDeadline = Math.min(sharedEndAt, attempt.questionDeadline || now + firstQMs);
      }
    }

    session.activityLogs.unshift({
      id: `log-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      message:
        releasedCount > 0
          ? `Faculty started the live examination. ${releasedCount} waiting student${releasedCount === 1 ? '' : 's'} began simultaneously.`
          : 'Faculty started the live examination. Shared timer is now counting down.',
    });
  } else if (nextStatus === 'Closed') {
    session.durationEndAt = session.durationEndAt ? Math.min(session.durationEndAt, now) : now;
    session.exam = { ...session.exam, status: 'Completed' };
    state.exams.set(session.exam.id, session.exam);
    session.activityLogs.unshift({
      id: `log-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      message: `Session status changed to Closed.`,
    });
  }

  persistBackendState(state);
  return { session: toPublicSession(session) };
}

export function deleteClassroomSessionsByExamId(input: {
  examId?: string;
  sessionId?: string;
  actorEmail?: string;
  isAdmin?: boolean;
}): { deletedCount: number; error?: string; httpStatus?: number } {
  const state = initBackend();
  const normalizedActor = input.actorEmail?.trim().toLowerCase() ?? '';
  const toDelete: StoredClassroomSession[] = [];

  for (const session of state.sessions.values()) {
    const matches =
      (input.sessionId && session.id === input.sessionId) ||
      (input.examId && session.exam.id === input.examId);
    if (!matches) continue;

    if (!input.isAdmin && session.teacherEmail && normalizedActor) {
      if (session.teacherEmail.trim().toLowerCase() !== normalizedActor) {
        return {
          deletedCount: 0,
          error: 'You do not have permission to delete this examination session.',
          httpStatus: 403,
        };
      }
    }
    toDelete.push(session);
  }

  for (const session of toDelete) {
    for (const aId of session.attemptIds) {
      state.attempts.delete(aId);
    }
    for (const [hash, rec] of state.qrTokens.entries()) {
      if (rec.sessionId === session.id) {
        state.qrTokens.delete(hash);
      }
    }
    if (state.activeSessionByExamId.get(session.exam.id) === session.id) {
      state.activeSessionByExamId.delete(session.exam.id);
    }
    state.sessions.delete(session.id);
  }

  if (input.examId) {
    state.exams.delete(input.examId);
    state.activeSessionByExamId.delete(input.examId);
  }

  if (toDelete.length > 0 || input.examId) {
    persistBackendState(state);
  }

  return { deletedCount: toDelete.length };
}

export function stopClassroomSessionEarly(sessionId: string): {
  session?: PublicClassroomSession;
  liveStudents?: LiveSessionStudent[];
  activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
  error?: string;
} {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return { error: 'Classroom session not found.' };

  const now = Date.now();
  session.status = 'Closed';
  session.durationEndAt = session.durationEndAt !== null ? Math.min(session.durationEndAt, now) : now;
  session.exam = { ...session.exam, status: 'Completed' };
  state.exams.set(session.exam.id, session.exam);

  // Immediately expire any active QR tokens for this session
  for (const rec of state.qrTokens.values()) {
    if (rec.sessionId === session.id && rec.expiresAt > now) {
      rec.expiresAt = now - 1;
    }
  }

  // Auto-submit all active student attempts so nobody remains stuck in progress
  let autoSubmittedCount = 0;
  for (const aId of session.attemptIds) {
    const attempt = state.attempts.get(aId);
    if (!attempt || attempt.status === 'submitted') continue;
    attempt.autoSubmittedReason = 'Examination ended early by faculty.';
    finalizeAndGradeAttempt(attempt, session, now);
    if (attempt.result) {
      attempt.result.teacherFeedback = 'Examination ended early by faculty. Automatically evaluated.';
    }
    autoSubmittedCount += 1;
  }

  session.activityLogs.unshift({
    id: `log-stop-${now}-${session.id}`,
    timestamp: now,
    message:
      autoSubmittedCount > 0
        ? `Faculty stopped the examination early. ${autoSubmittedCount} active attempt${autoSubmittedCount === 1 ? '' : 's'} submitted automatically.`
        : `Faculty stopped the examination early.`,
  });

  evaluateSessionAutoRelease(session, now);
  persistBackendState(state);

  const details = getClassroomSessionDetails(session.id);
  return {
    session: details?.session ?? toPublicSession(session),
    liveStudents: details?.liveStudents ?? [],
    activityLogs: details?.activityLogs ?? session.activityLogs.slice(0, 20),
  };
}

export function toggleSessionResultsPublished(
  sessionId: string,
  published: boolean
): PublicClassroomSession | null {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return null;
  session.exam = { ...session.exam, resultsPublished: published };
  state.exams.set(session.exam.id, session.exam);
  for (const aId of session.attemptIds) {
    const attempt = state.attempts.get(aId);
    if (attempt?.result) {
      attempt.result.resultsPublished = published;
    }
  }
  session.activityLogs.unshift({
    id: `log-pub-${Date.now()}-${session.id}`,
    timestamp: Date.now(),
    message: published
      ? `Results released to students for ${session.exam.title}.`
      : `Results hidden from students for ${session.exam.title}.`,
  });
  persistBackendState(state);
  return toPublicSession(session);
}

export function updateSessionAutoRelease(
  sessionId: string,
  enabled: boolean
): PublicClassroomSession | null {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return null;
  session.exam = { ...session.exam, autoReleaseResultsOnEnd: enabled };
  state.exams.set(session.exam.id, session.exam);
  evaluateSessionAutoRelease(session, Date.now());
  persistBackendState(state);
  return toPublicSession(session);
}

export interface StudentLookupQuery {
  studentId?: string;
  rollNo?: string;
  email?: string;
  fallbackRollNos?: string[];
}

function buildStudentMatchContext(
  query?: string | StudentLookupQuery
): { studentId: string; candidateRolls: Set<string> } {
  if (!query) {
    return { studentId: '', candidateRolls: new Set() };
  }
  if (typeof query === 'string') {
    const clean = query.trim().toLowerCase();
    const candidateRolls = new Set<string>();
    if (clean && !isGenericRollPlaceholder(clean)) {
      candidateRolls.add(clean);
    }
    return { studentId: '', candidateRolls };
  }

  const studentId = query.studentId?.trim() ?? '';
  const candidateRolls = new Set<string>();
  const rawRolls = [
    query.rollNo,
    extractRegNoFromStudentEmail(query.email),
    ...(query.fallbackRollNos ?? []),
  ];
  for (const r of rawRolls) {
    const clean = (r ?? '').trim().toLowerCase();
    if (clean && !isGenericRollPlaceholder(clean)) {
      candidateRolls.add(clean);
    }
  }
  return { studentId, candidateRolls };
}

function doesAttemptBelongToStudent(
  attempt: StoredStudentAttempt,
  ctx: { studentId: string; candidateRolls: Set<string> }
): boolean {
  if (ctx.studentId && attempt.studentId === ctx.studentId) {
    return true;
  }
  const attemptRoll = attempt.rollNo.trim().toLowerCase();
  if (attemptRoll && !isGenericRollPlaceholder(attemptRoll) && ctx.candidateRolls.has(attemptRoll)) {
    return true;
  }
  return false;
}

export function syncStudentIdentityInExamBackend(input: {
  studentId: string;
  studentName?: string;
  rollNo?: string;
}): number {
  const state = initBackend();
  const cleanId = input.studentId.trim();
  const cleanName = input.studentName?.trim();
  const cleanRoll = input.rollNo?.trim();
  if (!cleanId || (!cleanName && !cleanRoll)) return 0;

  let updated = 0;
  for (const attempt of state.attempts.values()) {
    if (attempt.studentId !== cleanId) continue;
    if (cleanName) {
      attempt.studentName = cleanName;
      if (attempt.receipt) attempt.receipt.candidateName = cleanName;
      if (attempt.result) attempt.result.studentName = cleanName;
    }
    if (cleanRoll) {
      attempt.rollNo = cleanRoll;
      if (attempt.receipt) attempt.receipt.candidateRollNo = cleanRoll;
      if (attempt.result) attempt.result.rollNo = cleanRoll;
    }
    updated += 1;
  }
  if (updated > 0) {
    persistBackendState(state);
  }
  return updated;
}

export function listPublishedResultsForStudent(
  query?: string | StudentLookupQuery
): StudentPublishedResultItem[] {
  const state = initBackend();
  const now = Date.now();
  const matchCtx = buildStudentMatchContext(query);
  if (!matchCtx.studentId && matchCtx.candidateRolls.size === 0) return [];
  const publishedItems: StudentPublishedResultItem[] = [];
  const seenAttemptIds = new Set<string>();

  for (const session of state.sessions.values()) {
    evaluateSessionAutoRelease(session, now);
    if (!session.exam.resultsPublished) continue;

    for (const aId of session.attemptIds) {
      if (seenAttemptIds.has(aId)) continue;
      const attempt = state.attempts.get(aId);
      if (!attempt) continue;
      syncAttemptTimersInternal(attempt, session, now);
      if (attempt.status !== 'submitted' || !attempt.result) continue;

      if (!doesAttemptBelongToStudent(attempt, matchCtx)) {
        continue;
      }
      seenAttemptIds.add(aId);

      const reviews = attempt.orderedQuestions.map((q) => {
        const rev = attempt.result?.questionReviews.find((r) => r.questionId === q.id);
        const correctText = q.correctOriginalIndices
          .map((origIdx) => {
            const dispIdx = q.optionPermutation.indexOf(origIdx);
            return dispIdx >= 0 ? q.options[dispIdx] : '';
          })
          .filter(Boolean)
          .join(', ');

        return {
          questionId: q.id,
          questionNumber: q.orderNumber,
          prompt: q.text,
          studentAnswer: rev?.studentAnswer ?? 'Unanswered',
          correctAnswer: correctText || '—',
          isCorrect: Boolean(rev?.isCorrect),
          marksAwarded: rev?.marksAwarded ?? 0,
          maxMarks: q.marks,
          explanation: q.explanation,
        };
      });

      publishedItems.push({
        id: attempt.result.id,
        examId: attempt.examId,
        title: attempt.examTitle,
        subjectCode: attempt.subjectCode,
        publishedDate: attempt.result.submissionTime,
        publishedAtMs: attempt.submittedAtMs ?? attempt.startedAt,
        obtainedMarks: attempt.result.obtainedMarks,
        totalMarks: attempt.result.totalMarks,
        percentage: attempt.result.percentage,
        passed: attempt.result.passed,
        teacherFeedback: attempt.result.teacherFeedback,
        reviewerName: session.teacherName,
        reviews,
      });
    }
  }

  return publishedItems.sort((a, b) => (b.publishedAtMs ?? 0) - (a.publishedAtMs ?? 0));
}

export function listStudentAttemptHistory(
  query?: string | StudentLookupQuery
): StudentHistoryRecord[] {
  const state = initBackend();
  const now = Date.now();
  const matchCtx = buildStudentMatchContext(query);
  if (!matchCtx.studentId && matchCtx.candidateRolls.size === 0) return [];
  const historyItems: StudentHistoryRecord[] = [];
  const seenAttemptIds = new Set<string>();

  for (const session of state.sessions.values()) {
    evaluateSessionAutoRelease(session, now);
    const resultsPublished = Boolean(session.exam.resultsPublished);

    for (const aId of session.attemptIds) {
      if (seenAttemptIds.has(aId)) continue;
      const attempt = state.attempts.get(aId);
      if (!attempt) continue;
      syncAttemptTimersInternal(attempt, session, now);
      if (attempt.status !== 'submitted' || !attempt.result) continue;

      if (!doesAttemptBelongToStudent(attempt, matchCtx)) {
        continue;
      }
      seenAttemptIds.add(aId);

      historyItems.push({
        id: `hist-${attempt.id}`,
        examId: attempt.examId,
        title: attempt.examTitle,
        subjectCode: attempt.subjectCode,
        attemptDate: attempt.result.submissionTime,
        submittedAtMs: attempt.submittedAtMs ?? attempt.startedAt,
        resultsPublished,
        obtainedMarks: resultsPublished ? attempt.result.obtainedMarks : 0,
        totalMarks: attempt.result.totalMarks,
        percentage: resultsPublished ? attempt.result.percentage : 0,
        passed: resultsPublished ? attempt.result.passed : false,
        resultId: resultsPublished ? attempt.result.id : undefined,
      });
    }
  }

  return historyItems.sort((a, b) => (b.submittedAtMs ?? 0) - (a.submittedAtMs ?? 0));
}

export function issueDynamicQRToken(sessionId: string): {
  token?: string;
  expiresAt?: number;
  serverNow?: number;
  ttlSeconds?: number;
  session?: PublicClassroomSession;
  error?: string;
} {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) {
    return { error: 'Classroom session not found.' };
  }
  if (session.status === 'Closed') {
    return { error: 'Cannot issue QR tokens for a closed classroom session.' };
  }

  const now = Date.now();
  // Prune tokens older than 10 minutes to bound memory while preserving recent expired check messages
  for (const [hash, rec] of state.qrTokens.entries()) {
    if (now - rec.expiresAt > 10 * 60 * 1000) {
      state.qrTokens.delete(hash);
    }
  }

  const nonce = crypto.randomBytes(16).toString('base64url');
  // Visual QR rotates every 10s on projector; allow a 45s server acceptance window so camera scan + browser load never falsely expires
  const expiresAt = now + 45_000;
  const payload = `${session.id}.${now}.${nonce}`;
  const sig = crypto.createHmac('sha256', state.hmacSecret).update(payload).digest('base64url');
  const token = `${payload}.${sig}`;
  const tokenHash = hashToken(token);

  state.qrTokens.set(tokenHash, {
    tokenHash,
    sessionId: session.id,
    examId: session.exam.id,
    issuedAt: now,
    expiresAt,
    consumed: false,
  });
  persistBackendState(state);

  return {
    token,
    expiresAt,
    serverNow: now,
    ttlSeconds: 10,
    session: toPublicSession(session),
  };
}

function checkRateLimit(key: string): boolean {
  const state = initBackend();
  const now = Date.now();
  const existing = state.joinRateLimits.get(key);
  if (!existing || now > existing.resetAt) {
    state.joinRateLimits.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= 25) {
    return false;
  }
  existing.count += 1;
  return true;
}

function verifyTokenSignature(token: string): boolean {
  const state = initBackend();
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const payload = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const providedSig = parts[3];
  const expectedSig = crypto
    .createHmac('sha256', state.hmacSecret)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function joinSessionWithQRToken(input: {
  rawToken: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  clientKey?: string;
}): {
  attempt?: PublicStudentAttempt;
  error?: string;
  code?: string;
  httpStatus?: number;
} {
  const state = initBackend();
  const rateKey = input.clientKey || input.studentId || 'anon';
  if (!checkRateLimit(rateKey)) {
    return {
      code: 'RATE_LIMITED',
      error: 'Too many verification attempts. Please wait a moment before scanning again.',
      httpStatus: 429,
    };
  }

  const token = extractQRToken(input.rawToken);
  if (!token || !verifyTokenSignature(token)) {
    return {
      code: 'QR_INVALID',
      error: 'Invalid classroom QR code. Please scan the live QR code displayed by your teacher.',
      httpStatus: 400,
    };
  }

  const tokenHash = hashToken(token);
  const record = state.qrTokens.get(tokenHash);
  if (!record) {
    return {
      code: 'QR_EXPIRED',
      error: 'QR code expired. Please scan the latest QR code displayed in your classroom.',
      httpStatus: 410,
    };
  }

  const now = Date.now();
  if (now > record.expiresAt) {
    return {
      code: 'QR_EXPIRED',
      error: 'QR code expired. Please scan the latest QR code displayed in your classroom.',
      httpStatus: 410,
    };
  }

  const session = state.sessions.get(record.sessionId);
  if (session) {
    evaluateSessionAutoRelease(session, now);
  }
  if (!session || session.status === 'Closed') {
    return {
      code: 'SESSION_CLOSED',
      error: 'This classroom examination session has ended and is no longer accepting entries.',
      httpStatus: 403,
    };
  }

  // Record latest scanner for audit; allow all classroom students to scan the same active rotating QR during its short window
  record.consumedByStudentId = input.studentId;

  // Check for existing attempt by the same student in this session
  const inputRollNormalized = input.rollNo.trim().toLowerCase();
  const canMatchByRoll =
    inputRollNormalized.length > 0 && !isGenericRollPlaceholder(inputRollNormalized);
  for (const existingAttemptId of session.attemptIds) {
    const existing = state.attempts.get(existingAttemptId);
    if (
      existing &&
      (existing.studentId === input.studentId ||
        (canMatchByRoll && existing.rollNo.trim().toLowerCase() === inputRollNormalized))
    ) {
      if (existing.status === 'submitted') {
        return {
          code: 'ALREADY_SUBMITTED',
          error: 'You have already submitted this examination.',
          httpStatus: 409,
        };
      }
      syncAttemptTimersInternal(existing, session, now);
      persistBackendState(state);
      return { attempt: toPublicAttempt(existing, now) };
    }
  }

  // Build randomized question & option snapshots for this student attempt
  const baseOrder = session.exam.randomizeQuestions
    ? shuffleIndices(session.questions.length)
    : Array.from({ length: session.questions.length }, (_, i) => i);

  const orderedQuestions: AttemptQuestionSnapshot[] = baseOrder.map((srcIdx, orderIdx) => {
    const q = session.questions[srcIdx];
    const origOptions = q.options ?? [];
    const optionPermutation =
      session.exam.randomizeOptions && origOptions.length > 1
        ? shuffleIndices(origOptions.length)
        : Array.from({ length: origOptions.length }, (_, i) => i);
    const shuffledOptions = optionPermutation.map((origIdx) => origOptions[origIdx]);
    const timeLimitSeconds = session.perQuestionSeconds[q.id] ?? 60;

    return {
      id: q.id,
      orderNumber: orderIdx + 1,
      type: q.type,
      topic: q.topic,
      marks: q.marks,
      timeLimitSeconds,
      text: q.text,
      options: shuffledOptions,
      optionPermutation,
      correctOriginalIndices: q.correctIndices ?? [],
      explanation: q.explanation,
    };
  });

  const examDurationMs = Math.max(60, session.exam.durationMinutes * 60) * 1000;
  const isWaitingMode = session.status === 'Waiting for Students';

  let examDeadline = 0;
  let questionDeadline = 0;
  if (!isWaitingMode) {
    // Synchronized end time: ALL students in this live session share the EXACT same end time
    if (session.durationEndAt === null) {
      session.liveStartedAt = now;
      session.durationEndAt = now + examDurationMs;
    }
    if (now >= session.durationEndAt) {
      evaluateSessionAutoRelease(session, now);
      return {
        code: 'SESSION_CLOSED',
        error: 'This classroom examination session has ended and is no longer accepting entries.',
        httpStatus: 403,
      };
    }
    examDeadline = session.durationEndAt;
    const firstQMs = (orderedQuestions[0]?.timeLimitSeconds ?? 60) * 1000;
    questionDeadline = Math.min(examDeadline, now + firstQMs);
  }

  const totalMarks = orderedQuestions.reduce((acc, q) => acc + q.marks, 0) || session.exam.totalMarks;
  const attemptId = `att-${session.id}-${crypto.randomBytes(6).toString('hex')}`;

  const attempt: StoredStudentAttempt = {
    id: attemptId,
    sessionId: session.id,
    examId: session.exam.id,
    examTitle: session.exam.title,
    subjectCode: session.exam.subjectCode,
    studentId: input.studentId.trim() || `stu-${Date.now()}`,
    studentName: input.studentName.trim() || 'Student Candidate',
    rollNo: input.rollNo.trim() || 'ROLL-001',
    status: isWaitingMode ? 'waiting' : 'in_progress',
    orderedQuestions,
    currentQuestionIndex: 0,
    lockedQuestionIndices: [],
    answersByQuestionId: {},
    startedAt: now,
    lastSeenAt: now,
    examDeadline,
    questionStartedAt: now,
    questionDeadline,
    violationsCount: 0,
    maxTabWarnings: Math.max(1, session.exam.maxTabWarnings || 3),
    requireFullscreen: session.exam.requireFullscreen ?? true,
    detectOverlayBlur: session.exam.detectOverlayBlur ?? true,
    blockCopySelection: session.exam.blockCopySelection ?? true,
    showStudentWatermark: session.exam.showStudentWatermark ?? true,
    autoSubmitOnMaxWarnings: session.exam.autoSubmitOnMaxWarnings ?? true,
    events: [],
    negativeMarking: session.exam.negativeMarking,
    negativeMarksValue: session.exam.negativeMarksValue,
    oneQuestionAtATime: session.exam.oneQuestionAtATime ?? true,
    disableBackwardNavigation: session.exam.disableBackwardNavigation ?? true,
    autoAdvanceOnQuestionTimeout: session.exam.autoAdvanceOnQuestionTimeout ?? true,
    totalMarks,
    passingMarks: session.exam.passingMarks,
  };

  state.attempts.set(attemptId, attempt);
  session.attemptIds.push(attemptId);
  const joinLabel = resolveAttemptIdentity(attempt).formatted;
  session.activityLogs.unshift({
    id: `log-${now}-${attemptId}`,
    timestamp: now,
    message: isWaitingMode
      ? `${joinLabel} joined the classroom waiting room via QR.`
      : `${joinLabel} authenticated via classroom QR.`,
  });
  persistBackendState(state);

  return { attempt: toPublicAttempt(attempt, now) };
}

function finalizeAndGradeAttempt(
  attempt: StoredStudentAttempt,
  session: StoredClassroomSession | undefined,
  now: number
): void {
  if (attempt.status === 'submitted') return;

  attempt.status = 'submitted';
  attempt.submittedAtMs = now;
  for (let i = 0; i < attempt.orderedQuestions.length; i++) {
    if (!attempt.lockedQuestionIndices.includes(i)) {
      attempt.lockedQuestionIndices.push(i);
    }
  }

  let obtainedMarks = 0;
  let answeredCount = 0;
  let unansweredCount = 0;

  const questionReviews = attempt.orderedQuestions.map((q) => {
    const selectedDisplay = attempt.answersByQuestionId[q.id] ?? [];
    const selectedOriginal = selectedDisplay.map((dIdx) => q.optionPermutation[dIdx]).filter((v) => v !== undefined);
    const hasAnswer = selectedOriginal.length > 0;
    if (hasAnswer) answeredCount += 1;
    else unansweredCount += 1;

    const correctSet = q.correctOriginalIndices;
    const isCorrect =
      hasAnswer &&
      selectedOriginal.length === correctSet.length &&
      selectedOriginal.every((idx) => correctSet.includes(idx));

    let marksAwarded = 0;
    if (isCorrect) {
      marksAwarded = q.marks;
    } else if (hasAnswer && attempt.negativeMarking && attempt.negativeMarksValue > 0) {
      marksAwarded = -attempt.negativeMarksValue;
    }

    obtainedMarks += marksAwarded;

    const studentAnswerText = hasAnswer
      ? selectedDisplay.map((dIdx) => q.options[dIdx] ?? '').filter(Boolean).join(', ')
      : 'Unanswered';

    const correctAnswerText = q.correctOriginalIndices
      .map((origIdx) => {
        const dispIdx = q.optionPermutation.indexOf(origIdx);
        return dispIdx >= 0 ? q.options[dispIdx] : '';
      })
      .filter(Boolean)
      .join(', ');

    return {
      questionId: q.id,
      questionNumber: q.orderNumber,
      type: q.type,
      prompt: q.text,
      studentAnswer: studentAnswerText,
      correctAnswer: correctAnswerText || '—',
      explanation: q.explanation,
      isCorrect: hasAnswer ? isCorrect : false,
      marksAwarded,
      maxMarks: q.marks,
    };
  });

  const clampedScore = Math.max(0, Number(obtainedMarks.toFixed(2)));
  const totalMarks = attempt.totalMarks || 1;
  const percentage = Number(((clampedScore / totalMarks) * 100).toFixed(1));
  const passed = clampedScore >= attempt.passingMarks || percentage >= 40;
  const safeSubjectCode = (attempt.subjectCode || 'EXAM').replace('-', '');
  const receiptId = `#PRK-${attempt.id.slice(-4).toUpperCase()}-${safeSubjectCode}`;

  const submittedAt = new Date(now).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const submitIdentity = resolveAttemptIdentity(attempt);
  const submitRoll = submitIdentity.regNo || attempt.rollNo;

  attempt.receipt = {
    receiptId,
    examTitle: attempt.examTitle,
    subjectCode: attempt.subjectCode,
    submittedAt,
    candidateName: submitIdentity.displayName,
    candidateRollNo: submitRoll,
    answeredCount,
    unansweredCount,
    markedCount: 0,
    totalQuestions: attempt.orderedQuestions.length,
    score: clampedScore,
    totalMarks: attempt.totalMarks,
  };

  attempt.result = {
    id: `res-${attempt.id}`,
    examId: attempt.examId,
    examTitle: attempt.examTitle || session?.exam.title,
    subject: session?.exam.subject,
    subjectCode: attempt.subjectCode,
    courseClass: session?.exam.courseClass,
    sessionId: attempt.sessionId,
    resultsPublished: session?.exam.resultsPublished ?? false,
    reviewerName: session?.teacherName ?? 'Faculty',
    studentId: attempt.studentId,
    studentName: submitIdentity.displayName,
    rollNo: submitRoll,
    obtainedMarks: clampedScore,
    totalMarks: attempt.totalMarks,
    percentage,
    passed,
    submissionTime: submittedAt,
    receiptId,
    teacherFeedback: 'Automatically evaluated upon submission.',
    questionReviews,
  };

  if (session) {
    session.activityLogs.unshift({
      id: `log-sub-${now}-${attempt.id}`,
      timestamp: now,
      message: `${submitIdentity.formatted} submitted examination (${answeredCount}/${attempt.orderedQuestions.length} answered).`,
    });
  }
}

function syncAttemptTimersInternal(
  attempt: StoredStudentAttempt,
  session: StoredClassroomSession | undefined,
  now: number
): void {
  if (attempt.status === 'submitted' || attempt.status === 'waiting') return;

  if (session?.status === 'Live' && session.durationEndAt !== null) {
    attempt.examDeadline = session.durationEndAt;
  }

  if (attempt.examDeadline > 0 && now >= attempt.examDeadline) {
    finalizeAndGradeAttempt(attempt, session, attempt.examDeadline);
    return;
  }

  // Advance through any elapsed per-question deadlines deterministically on server clock
  while (
    attempt.status === 'in_progress' &&
    attempt.autoAdvanceOnQuestionTimeout &&
    now >= attempt.questionDeadline
  ) {
    if (!attempt.lockedQuestionIndices.includes(attempt.currentQuestionIndex)) {
      attempt.lockedQuestionIndices.push(attempt.currentQuestionIndex);
    }

    const nextIdx = attempt.currentQuestionIndex + 1;
    if (nextIdx >= attempt.orderedQuestions.length) {
      finalizeAndGradeAttempt(attempt, session, now);
      return;
    }

    const prevDeadline = attempt.questionDeadline;
    attempt.currentQuestionIndex = nextIdx;
    attempt.questionStartedAt = prevDeadline;
    const nextLimitMs = (attempt.orderedQuestions[nextIdx]?.timeLimitSeconds ?? 60) * 1000;
    attempt.questionDeadline = Math.min(attempt.examDeadline, prevDeadline + nextLimitMs);
  }
}

function toPublicAttempt(attempt: StoredStudentAttempt, now: number): PublicStudentAttempt {
  const currentQ =
    attempt.status === 'in_progress'
      ? attempt.orderedQuestions[attempt.currentQuestionIndex] ?? null
      : null;

  const publicQ: PublicAttemptQuestion | null = currentQ
    ? {
        id: currentQ.id,
        orderNumber: currentQ.orderNumber,
        type: currentQ.type,
        topic: currentQ.topic,
        marks: currentQ.marks,
        timeLimitSeconds: currentQ.timeLimitSeconds,
        text: currentQ.text,
        options: currentQ.options,
      }
    : null;

  const answeredQuestionIndices: number[] = [];
  attempt.orderedQuestions.forEach((q, idx) => {
    if ((attempt.answersByQuestionId[q.id]?.length ?? 0) > 0) {
      answeredQuestionIndices.push(idx);
    }
  });

  const state = initBackend();
  const session = state.sessions.get(attempt.sessionId);
  if (session) {
    evaluateSessionAutoRelease(session, now);
  }
  const resultsPublished = session?.exam.resultsPublished ?? false;

  const examSecondsLeft =
    attempt.status === 'submitted'
      ? 0
      : attempt.status === 'waiting'
      ? Math.max(60, (session?.exam.durationMinutes ?? 1) * 60)
      : Math.max(0, Math.ceil((attempt.examDeadline - now) / 1000));
  const questionSecondsLeft =
    attempt.status === 'submitted'
      ? 0
      : attempt.status === 'waiting'
      ? attempt.orderedQuestions[0]?.timeLimitSeconds ?? 60
      : Math.max(0, Math.ceil((attempt.questionDeadline - now) / 1000));

  const publicIdentity = resolveAttemptIdentity(attempt);
  const publicRoll = publicIdentity.regNo || attempt.rollNo;

  // Hide score in receipt until teacher publishes results (integrity rule)
  const sanitizedReceipt = attempt.receipt
    ? {
        ...attempt.receipt,
        candidateName: publicIdentity.displayName,
        candidateRollNo: publicRoll,
        score: resultsPublished ? attempt.receipt.score : -1,
      }
    : undefined;

  return {
    id: attempt.id,
    sessionId: attempt.sessionId,
    examId: attempt.examId,
    examTitle: attempt.examTitle,
    subjectCode: attempt.subjectCode,
    studentId: attempt.studentId,
    studentName: publicIdentity.displayName,
    rollNo: publicRoll,
    status: attempt.status,
    sessionStatus: session?.status,
    currentQuestionIndex: attempt.currentQuestionIndex,
    totalQuestions: attempt.orderedQuestions.length,
    totalMarks: attempt.totalMarks,
    negativeMarking: attempt.negativeMarking,
    negativeMarksValue: attempt.negativeMarksValue,
    oneQuestionAtATime: attempt.oneQuestionAtATime,
    disableBackwardNavigation: attempt.disableBackwardNavigation,
    autoAdvanceOnQuestionTimeout: attempt.autoAdvanceOnQuestionTimeout,
    startedAt: attempt.startedAt,
    examDeadline: attempt.examDeadline,
    questionStartedAt: attempt.questionStartedAt,
    questionDeadline: attempt.questionDeadline,
    serverNow: now,
    examSecondsLeft,
    questionSecondsLeft,
    lockedQuestionIndices: [...attempt.lockedQuestionIndices],
    answeredQuestionIndices,
    currentSelectedIndices: currentQ ? [...(attempt.answersByQuestionId[currentQ.id] ?? [])] : [],
    currentQuestion: publicQ,
    violationsCount: attempt.violationsCount,
    maxTabWarnings: attempt.maxTabWarnings,
    requireFullscreen: attempt.requireFullscreen,
    detectOverlayBlur: attempt.detectOverlayBlur,
    blockCopySelection: attempt.blockCopySelection,
    showStudentWatermark: attempt.showStudentWatermark,
    autoSubmitOnMaxWarnings: attempt.autoSubmitOnMaxWarnings,
    autoSubmittedReason: attempt.autoSubmittedReason,
    lastTeacherWarning: attempt.lastTeacherWarning,
    receipt: sanitizedReceipt,
  };
}

export function getAttemptState(attemptId: string): PublicStudentAttempt | null {
  const state = initBackend();
  const attempt = state.attempts.get(attemptId);
  if (!attempt) return null;
  const session = state.sessions.get(attempt.sessionId);
  const now = Date.now();
  attempt.lastSeenAt = now;
  syncAttemptTimersInternal(attempt, session, now);
  return toPublicAttempt(attempt, now);
}

const VIOLATION_META: Record<
  AntiCheatViolationType,
  { title: string; countsAsStrike: boolean; logVerb: string }
> = {
  fullscreen_exit: {
    title: 'Exited Fullscreen Mode',
    countsAsStrike: true,
    logVerb: 'exited mandatory fullscreen',
  },
  overlay_blur: {
    title: 'Overlay / Circle to Search Focus Loss',
    countsAsStrike: true,
    logVerb: 'triggered screen blur / floating overlay',
  },
  tab_switch: {
    title: 'Tab or App Switch Detected',
    countsAsStrike: true,
    logVerb: 'switched tab or app',
  },
  split_screen: {
    title: 'Split-Screen / Window Resize Detected',
    countsAsStrike: true,
    logVerb: 'resized window / split-screen',
  },
  copy_attempt: {
    title: 'Copy / Restricted Shortcut Blocked',
    countsAsStrike: false,
    logVerb: 'attempted copy or restricted shortcut',
  },
};

export function handleAttemptAction(input: {
  attemptId: string;
  questionId?: string;
  selectedDisplayIndices?: number[];
  action: 'save' | 'next' | 'timeout' | 'tab_warning' | 'violation';
  violationType?: AntiCheatViolationType;
  violationDetail?: string;
}): { attempt?: PublicStudentAttempt; error?: string; httpStatus?: number } {
  const state = initBackend();
  const attempt = state.attempts.get(input.attemptId);
  if (!attempt) {
    return { error: 'Examination attempt not found.', httpStatus: 404 };
  }

  const session = state.sessions.get(attempt.sessionId);
  const now = Date.now();
  attempt.lastSeenAt = now;

  // Before running timer sync, save the student's in-flight selection for the current question
  // if it arrived within a brief 3s network grace window of the question/exam deadline.
  if (
    attempt.status === 'in_progress' &&
    (input.action === 'save' || input.action === 'next' || input.action === 'timeout') &&
    Array.isArray(input.selectedDisplayIndices)
  ) {
    const preSyncQ = attempt.orderedQuestions[attempt.currentQuestionIndex];
    const withinFlightGrace =
      (!attempt.questionDeadline || now <= attempt.questionDeadline + 3000) &&
      (!attempt.examDeadline || now <= attempt.examDeadline + 3000);
    if (
      preSyncQ &&
      (!input.questionId || input.questionId === preSyncQ.id) &&
      withinFlightGrace
    ) {
      const validSelection = Array.from(
        new Set(
          input.selectedDisplayIndices.filter(
            (idx) => Number.isInteger(idx) && idx >= 0 && idx < preSyncQ.options.length
          )
        )
      );
      attempt.answersByQuestionId[preSyncQ.id] =
        preSyncQ.type === 'Multiple Select' ? validSelection : validSelection.slice(0, 1);
    }
  }

  syncAttemptTimersInternal(attempt, session, now);

  if (attempt.status === 'waiting') {
    return {
      attempt: toPublicAttempt(attempt, now),
      error: 'Examination has not started yet. Please wait for your faculty to click Start Live.',
      httpStatus: 409,
    };
  }

  if (attempt.status === 'submitted') {
    // Cleanly return the finalized attempt so the student client redirects smoothly to submission receipt
    return {
      attempt: toPublicAttempt(attempt, now),
    };
  }

  if (input.action === 'tab_warning' || input.action === 'violation') {
    const vType: AntiCheatViolationType =
      input.violationType && input.violationType in VIOLATION_META
        ? input.violationType
        : 'tab_switch';
    const meta = VIOLATION_META[vType];

    if (meta.countsAsStrike) {
      attempt.violationsCount += 1;
    }

    attempt.events.unshift({
      id: `ev-${now}-${Math.random().toString(36).slice(2, 6)}`,
      type: vType,
      title: meta.title,
      detail:
        input.violationDetail?.trim() ||
        `Recorded during Question ${attempt.currentQuestionIndex + 1}.`,
      timeLabel: new Date(now).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });

    const warnLabel = resolveAttemptIdentity(attempt).formatted;
    if (session) {
      session.activityLogs.unshift({
        id: `log-warn-${now}-${attempt.id}`,
        timestamp: now,
        message: `Anti-cheat alert: ${warnLabel} ${meta.logVerb} on Q${attempt.currentQuestionIndex + 1} (${attempt.violationsCount}/${attempt.maxTabWarnings} strikes).`,
      });
    }

    if (
      meta.countsAsStrike &&
      attempt.autoSubmitOnMaxWarnings &&
      attempt.violationsCount >= attempt.maxTabWarnings
    ) {
      attempt.autoSubmittedReason = `Automatically submitted after reaching ${attempt.violationsCount}/${attempt.maxTabWarnings} anti-cheat warnings (${meta.title}).`;
      finalizeAndGradeAttempt(attempt, session, now);
      if (attempt.result) {
        attempt.result.teacherFeedback = attempt.autoSubmittedReason;
      }
      if (session) {
        session.activityLogs.unshift({
          id: `log-autosub-${now}-${attempt.id}`,
          timestamp: now,
          message: `Auto-submitted: ${warnLabel} exceeded ${attempt.maxTabWarnings} integrity warnings.`,
        });
      }
    }

    persistBackendState(state);
    return { attempt: toPublicAttempt(attempt, now) };
  }

  const currentQ = attempt.orderedQuestions[attempt.currentQuestionIndex];
  if (!currentQ) {
    finalizeAndGradeAttempt(attempt, session, now);
    persistBackendState(state);
    return { attempt: toPublicAttempt(attempt, now) };
  }

  // Strict one-way navigation guard: never mutate a locked/non-current question.
  // If the server already advanced past input.questionId (e.g. timer auto-advance or duplicate Save & Next),
  // return the authoritative current state (200) instead of a disruptive 403 error.
  if (input.questionId && input.questionId !== currentQ.id) {
    return {
      attempt: toPublicAttempt(attempt, now),
    };
  }

  if (Array.isArray(input.selectedDisplayIndices)) {
    const validSelection = Array.from(
      new Set(
        input.selectedDisplayIndices.filter(
          (idx) => Number.isInteger(idx) && idx >= 0 && idx < currentQ.options.length
        )
      )
    );
    attempt.answersByQuestionId[currentQ.id] =
      currentQ.type === 'Multiple Select' ? validSelection : validSelection.slice(0, 1);
  }

  if (input.action === 'next' || input.action === 'timeout') {
    if (!attempt.lockedQuestionIndices.includes(attempt.currentQuestionIndex)) {
      attempt.lockedQuestionIndices.push(attempt.currentQuestionIndex);
    }

    const nextIdx = attempt.currentQuestionIndex + 1;
    if (nextIdx >= attempt.orderedQuestions.length) {
      finalizeAndGradeAttempt(attempt, session, now);
    } else {
      attempt.currentQuestionIndex = nextIdx;
      attempt.questionStartedAt = now;
      const nextLimitMs = (attempt.orderedQuestions[nextIdx]?.timeLimitSeconds ?? 60) * 1000;
      attempt.questionDeadline = Math.min(attempt.examDeadline, now + nextLimitMs);
    }
  }

  persistBackendState(state);
  return { attempt: toPublicAttempt(attempt, now) };
}

export function performTeacherAttemptAction(input: {
  sessionId: string;
  attemptId?: string;
  studentId?: string;
  action: 'clear_flags' | 'send_warning' | 'force_submit';
  message?: string;
}): { ok?: boolean; error?: string; httpStatus?: number } {
  const state = initBackend();
  const session = state.sessions.get(input.sessionId);
  if (!session) {
    return { error: 'Classroom session not found.', httpStatus: 404 };
  }

  let target: StoredStudentAttempt | undefined;
  if (input.attemptId) {
    target = state.attempts.get(input.attemptId);
  }
  if (!target && input.studentId) {
    for (const aId of session.attemptIds) {
      const candidate = state.attempts.get(aId);
      if (candidate && candidate.studentId === input.studentId) {
        target = candidate;
        break;
      }
    }
  }
  if (!target || target.sessionId !== session.id) {
    return { error: 'Student attempt not found in this session.', httpStatus: 404 };
  }

  const now = Date.now();
  const targetLabel = resolveAttemptIdentity(target).formatted;
  if (input.action === 'clear_flags') {
    target.violationsCount = 0;
    target.events = target.events.map((ev) => ({ ...ev, acknowledged: true }));
    session.activityLogs.unshift({
      id: `log-clear-${now}-${target.id}`,
      timestamp: now,
      message: `Faculty cleared anti-cheat flags for ${targetLabel}.`,
    });
    persistBackendState(state);
    return { ok: true };
  }

  if (input.action === 'send_warning') {
    const notice =
      input.message?.trim() ||
      'Please remain in fullscreen mode and keep your focus on the examination screen.';
    target.lastTeacherWarning = notice;
    session.activityLogs.unshift({
      id: `log-msg-${now}-${target.id}`,
      timestamp: now,
      message: `Faculty sent warning to ${targetLabel}.`,
    });
    persistBackendState(state);
    return { ok: true };
  }

  if (input.action === 'force_submit') {
    if (target.status !== 'submitted') {
      target.autoSubmittedReason = 'Force-submitted by classroom invigilator.';
      finalizeAndGradeAttempt(target, session, now);
      if (target.result) {
        target.result.teacherFeedback = target.autoSubmittedReason;
      }
      session.activityLogs.unshift({
        id: `log-force-${now}-${target.id}`,
        timestamp: now,
        message: `Faculty force-submitted examination for ${targetLabel}.`,
      });
      persistBackendState(state);
    }
    return { ok: true };
  }

  return { error: 'Unsupported faculty action.', httpStatus: 400 };
}

export function submitAttemptExplicitly(
  attemptId: string,
  lastAnswer?: { questionId?: string; selectedDisplayIndices?: number[] }
): {
  attempt?: PublicStudentAttempt;
  error?: string;
  httpStatus?: number;
} {
  const state = initBackend();
  const attempt = state.attempts.get(attemptId);
  if (!attempt) {
    return { error: 'Examination attempt not found.', httpStatus: 404 };
  }

  const session = state.sessions.get(attempt.sessionId);
  const now = Date.now();
  if (attempt.status === 'waiting') {
    return {
      attempt: toPublicAttempt(attempt, now),
      error: 'Cannot submit before faculty starts the live examination.',
      httpStatus: 409,
    };
  }

  if (
    attempt.status === 'in_progress' &&
    lastAnswer?.questionId &&
    Array.isArray(lastAnswer.selectedDisplayIndices)
  ) {
    const currentQ = attempt.orderedQuestions[attempt.currentQuestionIndex];
    if (currentQ && currentQ.id === lastAnswer.questionId) {
      const validSelection = Array.from(
        new Set(
          lastAnswer.selectedDisplayIndices.filter(
            (idx) => Number.isInteger(idx) && idx >= 0 && idx < currentQ.options.length
          )
        )
      );
      attempt.answersByQuestionId[currentQ.id] =
        currentQ.type === 'Multiple Select' ? validSelection : validSelection.slice(0, 1);
    }
  }

  syncAttemptTimersInternal(attempt, session, now);
  finalizeAndGradeAttempt(attempt, session, now);
  persistBackendState(state);

  return { attempt: toPublicAttempt(attempt, now) };
}

export function getTeacherStudentResultDetail(input: {
  idOrStudentId: string;
  examId?: string;
  sessionId?: string;
}): {
  found: boolean;
  locked?: boolean;
  resultsPublished?: boolean;
  sessionId?: string;
  examId?: string;
  examTitle?: string;
  subject?: string;
  subjectCode?: string;
  courseClass?: string;
  studentName?: string;
  rollNo?: string;
  result?: StudentExamResult;
} {
  const state = initBackend();
  const now = Date.now();
  const needle = input.idOrStudentId.trim();

  const findAttemptInSession = (
    session: StoredClassroomSession
  ): StoredStudentAttempt | undefined => {
    evaluateSessionAutoRelease(session, now);
    for (const aId of session.attemptIds) {
      const attempt = state.attempts.get(aId);
      if (!attempt) continue;
      syncAttemptTimersInternal(attempt, session, now);
      if (attempt.status !== 'submitted' || !attempt.result) continue;
      if (
        attempt.result.id === needle ||
        attempt.id === needle ||
        attempt.studentId === needle ||
        attempt.rollNo.toLowerCase() === needle.toLowerCase()
      ) {
        return attempt;
      }
    }
    return undefined;
  };

  let matchedSession: StoredClassroomSession | undefined;
  let matchedAttempt: StoredStudentAttempt | undefined;

  if (input.sessionId) {
    const sess = state.sessions.get(input.sessionId);
    if (sess) {
      const att = findAttemptInSession(sess);
      if (att) {
        matchedSession = sess;
        matchedAttempt = att;
      }
    }
  }

  if (!matchedAttempt) {
    const sessions = Array.from(state.sessions.values()).sort((a, b) => b.createdAt - a.createdAt);
    for (const sess of sessions) {
      if (input.examId && sess.exam.id !== input.examId) continue;
      const att = findAttemptInSession(sess);
      if (att) {
        matchedSession = sess;
        matchedAttempt = att;
        break;
      }
    }
  }

  if (!matchedSession || !matchedAttempt || !matchedAttempt.result) {
    return { found: false };
  }

  const detailIdentity = resolveAttemptIdentity(matchedAttempt);
  const detailRoll = detailIdentity.regNo || matchedAttempt.rollNo;

  const published = Boolean(matchedSession.exam.resultsPublished);
  if (!published) {
    return {
      found: true,
      locked: true,
      resultsPublished: false,
      sessionId: matchedSession.id,
      examId: matchedSession.exam.id,
      examTitle: matchedSession.exam.title,
      subject: matchedSession.exam.subject,
      subjectCode: matchedSession.exam.subjectCode,
      courseClass: matchedSession.exam.courseClass,
      studentName: detailIdentity.displayName,
      rollNo: detailRoll,
    };
  }

  const enrichedReviews = matchedAttempt.orderedQuestions.map((q) => {
    const existing = matchedAttempt!.result!.questionReviews.find((r) => r.questionId === q.id);
    const correctAnswerText = q.correctOriginalIndices
      .map((origIdx) => {
        const dispIdx = q.optionPermutation.indexOf(origIdx);
        return dispIdx >= 0 ? q.options[dispIdx] : '';
      })
      .filter(Boolean)
      .join(', ');

    return {
      questionId: q.id,
      questionNumber: q.orderNumber,
      type: q.type,
      prompt: q.text,
      studentAnswer: existing?.studentAnswer ?? 'Unanswered',
      correctAnswer: existing?.correctAnswer ?? (correctAnswerText || '—'),
      explanation: existing?.explanation ?? q.explanation,
      isCorrect: existing?.isCorrect ?? false,
      marksAwarded: existing?.marksAwarded ?? 0,
      maxMarks: q.marks,
    };
  });

  return {
    found: true,
    locked: false,
    resultsPublished: true,
    sessionId: matchedSession.id,
    examId: matchedSession.exam.id,
    examTitle: matchedSession.exam.title,
    subject: matchedSession.exam.subject,
    subjectCode: matchedSession.exam.subjectCode,
    courseClass: matchedSession.exam.courseClass,
    studentName: detailIdentity.displayName,
    rollNo: detailRoll,
    result: {
      ...matchedAttempt.result,
      studentName: detailIdentity.displayName,
      rollNo: detailRoll,
      examTitle: matchedSession.exam.title,
      subject: matchedSession.exam.subject,
      subjectCode: matchedSession.exam.subjectCode,
      courseClass: matchedSession.exam.courseClass,
      sessionId: matchedSession.id,
      resultsPublished: true,
      reviewerName: matchedSession.teacherName,
      questionReviews: enrichedReviews,
    },
  };
}

export function updateTeacherStudentResultEvaluation(input: {
  idOrStudentId: string;
  examId?: string;
  sessionId?: string;
  teacherFeedback: string;
  updatedMarks?: Record<string, number>;
}): { ok: boolean; result?: StudentExamResult; error?: string } {
  const detail = getTeacherStudentResultDetail({
    idOrStudentId: input.idOrStudentId,
    examId: input.examId,
    sessionId: input.sessionId,
  });
  if (!detail.found || !detail.sessionId) {
    return { ok: false, error: 'Student result record not found.' };
  }
  const state = initBackend();
  const session = state.sessions.get(detail.sessionId);
  if (!session) {
    return { ok: false, error: 'Classroom session not found.' };
  }
  const needle = input.idOrStudentId.trim();
  for (const aId of session.attemptIds) {
    const attempt = state.attempts.get(aId);
    if (!attempt?.result) continue;
    if (
      attempt.result.id === needle ||
      attempt.id === needle ||
      attempt.studentId === needle
    ) {
      const nextReviews = attempt.result.questionReviews.map((qr) => {
        if (input.updatedMarks && typeof input.updatedMarks[qr.questionId] === 'number') {
          const clamped = Math.min(qr.maxMarks, Math.max(0, input.updatedMarks[qr.questionId]));
          return { ...qr, marksAwarded: clamped, isCorrect: clamped >= qr.maxMarks };
        }
        return qr;
      });
      const obtainedMarks = Math.max(
        0,
        Number(nextReviews.reduce((acc, q) => acc + q.marksAwarded, 0).toFixed(2))
      );
      const totalMarks = attempt.result.totalMarks || 1;
      const percentage = Number(((obtainedMarks / totalMarks) * 100).toFixed(1));
      const passed = obtainedMarks >= attempt.passingMarks || percentage >= 40;
      attempt.result = {
        ...attempt.result,
        teacherFeedback: input.teacherFeedback,
        questionReviews: nextReviews,
        obtainedMarks,
        percentage,
        passed,
      };
      persistBackendState(state);
      return { ok: true, result: attempt.result };
    }
  }
  return { ok: false, error: 'Student result record not found.' };
}

