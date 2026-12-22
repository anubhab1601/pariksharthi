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
  fsBatchGetDocs,
  fsBatchWrite,
  fsDeleteDoc,
  fsGetDoc,
  fsListCollection,
  fsSetDoc,
  isFirestoreBackendConfigured,
  type FirestoreBatchWriteOp,
} from './firestore-backend';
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

export const QR_DISPLAY_TTL_SECONDS = 10;
// Visual QR rotates every 10s; allow only 2s total scan-to-server margin so shared screenshots expire immediately after the 10s classroom window
export const QR_MAX_ACCEPTANCE_MS = 12_000;
const WAITING_DISCONNECT_GRACE_MS = 300_000;
const LIVE_DISCONNECT_GRACE_MS = 120_000;
// Firestore retention helper for cleanup tooling (completed exams stay cleanly closed until deleted)
export function getClosedSessionRetentionSeconds(): number {
  const configured = Number(process.env.CLOSED_SESSION_RETENTION_SECONDS || 0);
  if (Number.isFinite(configured) && configured >= 60) {
    return Math.floor(configured);
  }
  return 24 * 60 * 60;
}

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
  enteredFullscreenAt?: number;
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
  qrValidAfterMs?: number;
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
  deletedExamIds: Set<string>;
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
  deletedExamIds?: string[];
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
  state.deletedExamIds = new Set(
    Array.isArray(parsed.deletedExamIds)
      ? parsed.deletedExamIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []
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
    deletedExamIds: Array.from(state.deletedExamIds.values()),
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
      deletedExamIds: new Set<string>(),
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
  globalThis.__pariksharthiKvCache = undefined;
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
): boolean {
  const state = initBackend();
  let mutated = false;

  // Auto-close live session once shared durationEndAt has elapsed
  if (
    session.status === 'Live' &&
    session.durationEndAt !== null &&
    now >= session.durationEndAt
  ) {
    session.status = 'Closed';
    session.qrValidAfterMs = now + 1;
    session.exam = { ...session.exam, status: 'Completed' };
    state.exams.set(session.exam.id, session.exam);
    if (state.activeSessionByExamId.get(session.exam.id) === session.id) {
      state.activeSessionByExamId.delete(session.exam.id);
    }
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

  if (session.activityLogs.length > 30) {
    session.activityLogs = session.activityLogs.slice(0, 30);
  }

  if (session.exam.resultsPublished) {
    if (mutated) persistBackendState(state);
    return mutated;
  }
  if (!session.exam.autoReleaseResultsOnEnd) {
    if (mutated) persistBackendState(state);
    return mutated;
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
    if (session.activityLogs.length > 30) {
      session.activityLogs = session.activityLogs.slice(0, 30);
    }
    mutated = true;
  }

  if (mutated) {
    persistBackendState(state);
  }
  return mutated;
}

function hasAttemptEnteredExam(attempt: StoredStudentAttempt): boolean {
  if (attempt.status === 'submitted') return true;
  if (attempt.status !== 'in_progress') return false;
  if (typeof attempt.enteredFullscreenAt === 'number' && attempt.enteredFullscreenAt > 0) {
    return true;
  }
  // Treat attempts that already answered or locked questions as having entered the exam
  if (
    Object.values(attempt.answersByQuestionId ?? {}).some((sel) => sel.length > 0) ||
    (Array.isArray(attempt.lockedQuestionIndices) && attempt.lockedQuestionIndices.length > 0) ||
    attempt.violationsCount > 0
  ) {
    return true;
  }
  return false;
}

function getAttemptLiveStatus(
  attempt: StoredStudentAttempt,
  now: number
): LiveSessionStudent['status'] {
  if (attempt.status === 'submitted') return 'Submitted';
  if (!hasAttemptEnteredExam(attempt)) {
    if (now - attempt.lastSeenAt > WAITING_DISCONNECT_GRACE_MS) return 'Disconnected';
    return 'Waiting';
  }
  if (now - attempt.lastSeenAt > LIVE_DISCONNECT_GRACE_MS) return 'Disconnected';
  if (attempt.violationsCount > 0) return 'Requires Attention';
  return 'In Progress';
}

function attemptStatusRank(status: StoredStudentAttempt['status']): number {
  if (status === 'submitted') return 3;
  if (status === 'in_progress') return 2;
  return 1;
}

function shouldPreferAttempt(
  candidate: StoredStudentAttempt,
  current: StoredStudentAttempt
): boolean {
  const candRank = attemptStatusRank(candidate.status);
  const currRank = attemptStatusRank(current.status);
  if (candRank !== currRank) return candRank > currRank;
  const candSeen = Math.max(candidate.lastSeenAt || 0, candidate.startedAt || 0);
  const currSeen = Math.max(current.lastSeenAt || 0, current.startedAt || 0);
  return candSeen > currSeen;
}

function pickCanonicalAttempts(
  session: StoredClassroomSession,
  state: BackendState
): {
  attempts: StoredStudentAttempt[];
  attemptsAreAuthoritative: boolean;
} {
  const uniqueIds = Array.from(new Set(session.attemptIds));
  const rawAttempts: StoredStudentAttempt[] = [];
  for (const aId of uniqueIds) {
    const a = state.attempts.get(aId);
    if (a) rawAttempts.push(a);
  }

  // Deduplicate accidental concurrent/double-scan attempts from the same student
  const canonicalByStudentId = new Map<string, StoredStudentAttempt>();
  const canonicalByRoll = new Map<string, StoredStudentAttempt>();

  for (const att of rawAttempts) {
    const sid = (att.studentId || '').trim();
    const rollNorm = (att.rollNo || '').trim().toLowerCase();
    const hasUniqueRoll =
      rollNorm.length > 0 && !isGenericRollPlaceholder(rollNorm);

    const existingById = sid ? canonicalByStudentId.get(sid) : undefined;
    const existingByRoll = hasUniqueRoll ? canonicalByRoll.get(rollNorm) : undefined;
    const existing = existingById ?? existingByRoll;

    if (!existing) {
      if (sid) canonicalByStudentId.set(sid, att);
      if (hasUniqueRoll) canonicalByRoll.set(rollNorm, att);
    } else if (shouldPreferAttempt(att, existing)) {
      if (sid) canonicalByStudentId.set(sid, att);
      if (existing.studentId?.trim()) canonicalByStudentId.set(existing.studentId.trim(), att);
      if (hasUniqueRoll) canonicalByRoll.set(rollNorm, att);
      const oldRoll = (existing.rollNo || '').trim().toLowerCase();
      if (oldRoll && !isGenericRollPlaceholder(oldRoll)) canonicalByRoll.set(oldRoll, att);
    }
  }

  const chosenSet = new Set<StoredStudentAttempt>();
  for (const att of canonicalByStudentId.values()) chosenSet.add(att);
  for (const att of canonicalByRoll.values()) chosenSet.add(att);

  const attempts = Array.from(chosenSet).sort((a, b) => a.startedAt - b.startedAt);
  const attemptsAreAuthoritative =
    !isFirestoreBackendConfigured() || getSyncCache().attemptsHydrated.has(session.id);

  return { attempts, attemptsAreAuthoritative };
}

function toPublicSession(session: StoredClassroomSession): PublicClassroomSession {
  const state = initBackend();
  const now = Date.now();
  evaluateSessionAutoRelease(session, now);

  const { attempts, attemptsAreAuthoritative } = pickCanonicalAttempts(session, state);

  let waitingCount = 0;
  let joinedCount = 0;
  let submittedCount = 0;
  let flaggedCount = 0;
  let inProgressCount = 0;
  let disconnectedCount = 0;

  for (const a of attempts) {
    syncAttemptTimersInternal(a, session, now);
    const liveStatus = getAttemptLiveStatus(a, now);
    if (!hasAttemptEnteredExam(a)) {
      // Students in the waiting lobby or on the fullscreen start gate count in Waiting (not Joined yet)
      waitingCount += 1;
    } else {
      // Only students who actually entered the exam in fullscreen (or submitted) increment Joined
      joinedCount += 1;
      if (liveStatus === 'Submitted') {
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
  }

  if (!attemptsAreAuthoritative && joinedCount === 0 && waitingCount === 0) {
    const pendingCount = new Set(session.attemptIds).size;
    if (session.status === 'Waiting for Students') {
      waitingCount = pendingCount;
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
    joinedCount,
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

export function listDeletedExamIds(): string[] {
  const state = initBackend();
  return Array.from(state.deletedExamIds.values());
}

export function listClassroomSessions(options?: {
  teacherEmail?: string;
  includeAll?: boolean;
}): PublicClassroomSession[] {
  const state = initBackend();
  const normalizedTeacher = options?.teacherEmail?.trim().toLowerCase() ?? '';
  const allPublic = Array.from(state.sessions.values())
    .filter((session) => {
      if (state.deletedExamIds.has(session.exam.id)) return false;
      if (options?.includeAll) return true;
      if (!normalizedTeacher) return false;
      return (session.teacherEmail || '').trim().toLowerCase() === normalizedTeacher;
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toPublicSession);

  // Track the latest closed timestamp per examId so an older duplicate session can never
  // reappear as "Live" or "Waiting for Students" after faculty stopped/closed the exam.
  const latestClosedAtByExamId = new Map<string, number>();
  for (const sess of allPublic) {
    if (sess.status !== 'Closed') continue;
    const closedStamp = Math.max(sess.durationEndAt ?? 0, sess.createdAt);
    const prev = latestClosedAtByExamId.get(sess.examId) ?? 0;
    if (closedStamp > prev) {
      latestClosedAtByExamId.set(sess.examId, closedStamp);
    }
  }

  // Deduplicate active (non-closed) sessions per examId so race-created duplicates can never
  // inflate the "live" badge or hide the session containing waiting students.
  const bestActiveByExamId = new Map<string, PublicClassroomSession>();
  const closedSessions: PublicClassroomSession[] = [];
  for (const sess of allPublic) {
    if (sess.status === 'Closed') {
      closedSessions.push(sess);
      continue;
    }
    const closedStamp = latestClosedAtByExamId.get(sess.examId);
    if (closedStamp !== undefined && sess.createdAt <= closedStamp) {
      continue;
    }
    const prev = bestActiveByExamId.get(sess.examId);
    if (!prev) {
      bestActiveByExamId.set(sess.examId, sess);
      continue;
    }
    if (
      sess.joinedCount > prev.joinedCount ||
      (sess.joinedCount === prev.joinedCount && sess.createdAt > prev.createdAt)
    ) {
      bestActiveByExamId.set(sess.examId, sess);
    }
  }

  return [...bestActiveByExamId.values(), ...closedSessions].sort(
    (a, b) => b.createdAt - a.createdAt
  );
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
  const { attempts } = pickCanonicalAttempts(session, state);

  for (const attempt of attempts) {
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
          : !hasAttemptEnteredExam(attempt)
          ? 'Ready for Fullscreen'
          : liveStatus === 'Disconnected'
          ? 'No heartbeat'
          : `Q${attempt.currentQuestionIndex + 1}`,
      answeredCount,
      totalQuestions:
        attempt.orderedQuestions.length ||
        attempt.receipt?.totalQuestions ||
        attempt.result?.questionReviews.length ||
        0,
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
  preferredSessionId?: string;
  teacherName?: string;
  teacherEmail?: string;
  status?: ClassroomSessionStatus;
}): { session?: PublicClassroomSession; error?: string } {
  const state = initBackend();

  let exam = input.exam;
  if (exam) {
    state.deletedExamIds.delete(exam.id);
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

  // Fallback scan: never spawn a second active session for an exam that already has one
  let fallbackActive: StoredClassroomSession | undefined;
  for (const cand of state.sessions.values()) {
    if (cand.exam.id !== exam.id) continue;
    evaluateSessionAutoRelease(cand, Date.now());
    if (cand.status === 'Closed') continue;
    if (
      !fallbackActive ||
      cand.attemptIds.length > fallbackActive.attemptIds.length ||
      (cand.attemptIds.length === fallbackActive.attemptIds.length &&
        cand.createdAt > fallbackActive.createdAt)
    ) {
      fallbackActive = cand;
    }
  }
  if (fallbackActive) {
    state.activeSessionByExamId.set(exam.id, fallbackActive.id);
    return { session: toPublicSession(fallbackActive) };
  }

  const now = Date.now();
  const preferredId = input.preferredSessionId?.trim();
  const safePreferredId =
    preferredId && /^[a-zA-Z0-9_-]{4,128}$/.test(preferredId) ? preferredId : null;
  if (safePreferredId) {
    const byPreferred = state.sessions.get(safePreferredId);
    if (byPreferred && byPreferred.status !== 'Closed') {
      return { session: toPublicSession(byPreferred) };
    }
  }
  const cleanExamSlug = exam.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'exam';
  const sessionId =
    safePreferredId && !state.sessions.has(safePreferredId)
      ? safePreferredId
      : `sess-${cleanExamSlug}-${now.toString(36)}`;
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
        attempt.lastSeenAt = now;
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
    session.qrValidAfterMs = now + 1;
    session.exam = { ...session.exam, status: 'Completed' };
    state.exams.set(session.exam.id, session.exam);
    state.activeSessionByExamId.delete(session.exam.id);
    // Close any duplicate active sessions for the same exam so none linger in Live Monitoring
    for (const sibling of state.sessions.values()) {
      if (sibling.id !== session.id && sibling.exam.id === session.exam.id && sibling.status !== 'Closed') {
        sibling.status = 'Closed';
        sibling.durationEndAt = sibling.durationEndAt ? Math.min(sibling.durationEndAt, now) : now;
        sibling.qrValidAfterMs = now + 1;
        sibling.exam = { ...sibling.exam, status: 'Completed' };
      }
    }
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
    state.deletedExamIds.add(session.exam.id);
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
    state.deletedExamIds.add(input.examId);
    state.exams.delete(input.examId);
    state.activeSessionByExamId.delete(input.examId);
  }

  if (toDelete.length > 0 || input.examId) {
    persistBackendState(state);
  }

  return { deletedCount: toDelete.length };
}

function closeSingleSessionInternal(
  state: BackendState,
  session: StoredClassroomSession,
  now: number,
  reasonLabel: string
): number {
  session.status = 'Closed';
  session.durationEndAt = session.durationEndAt !== null ? Math.min(session.durationEndAt, now) : now;
  session.qrValidAfterMs = now + 1;
  session.exam = { ...session.exam, status: 'Completed' };
  state.exams.set(session.exam.id, session.exam);
  state.activeSessionByExamId.delete(session.exam.id);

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
    attempt.autoSubmittedReason = reasonLabel;
    finalizeAndGradeAttempt(attempt, session, now);
    if (attempt.result) {
      attempt.result.teacherFeedback = `${reasonLabel} Automatically evaluated.`;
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
  return autoSubmittedCount;
}

export function stopClassroomSessionEarly(sessionId: string): {
  session?: PublicClassroomSession;
  liveStudents?: LiveSessionStudent[];
  activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
  closedSessions?: StoredClassroomSession[];
  error?: string;
} {
  const state = initBackend();
  const session = state.sessions.get(sessionId);
  if (!session) return { error: 'Classroom session not found.' };

  const now = Date.now();
  const closedSessions: StoredClassroomSession[] = [];
  closeSingleSessionInternal(state, session, now, 'Examination ended early by faculty.');
  closedSessions.push(session);

  // Guarantee zero leftover duplicate active sessions for the same exam
  for (const sibling of state.sessions.values()) {
    if (sibling.id !== session.id && sibling.exam.id === session.exam.id && sibling.status !== 'Closed') {
      closeSingleSessionInternal(state, sibling, now, 'Examination ended early by faculty.');
      closedSessions.push(sibling);
    }
  }

  persistBackendState(state);

  const details = getClassroomSessionDetails(session.id);
  return {
    session: details?.session ?? toPublicSession(session),
    liveStudents: details?.liveStudents ?? [],
    activityLogs: details?.activityLogs ?? session.activityLogs.slice(0, 20),
    closedSessions,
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

      const reviews =
        attempt.orderedQuestions.length > 0
          ? attempt.orderedQuestions.map((q) => {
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
            })
          : attempt.result.questionReviews.map((rev) => ({
              questionId: rev.questionId,
              questionNumber: rev.questionNumber,
              prompt: rev.prompt,
              studentAnswer: rev.studentAnswer,
              correctAnswer: rev.correctAnswer || '—',
              isCorrect: Boolean(rev.isCorrect),
              marksAwarded: rev.marksAwarded,
              maxMarks: rev.maxMarks,
              explanation: rev.explanation,
            }));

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

export function issueDynamicQRToken(
  sessionId: string,
  options?: { manualRefresh?: boolean; nowMs?: number }
): {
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

  const now = options?.nowMs ?? Date.now();
  // Prune expired tokens from memory cache
  for (const [hash, rec] of state.qrTokens.entries()) {
    if (now - rec.expiresAt > 2 * 60 * 1000) {
      state.qrTokens.delete(hash);
    }
  }

  if (options?.manualRefresh) {
    // Manual QR refresh by faculty immediately revokes previously displayed QR codes
    session.qrValidAfterMs = now;
  }

  const nonce = crypto.randomBytes(16).toString('base64url');
  const expiresAt = now + QR_MAX_ACCEPTANCE_MS;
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
    ttlSeconds: QR_DISPLAY_TTL_SECONDS,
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

function parseSignedQRPayload(token: string): { sessionId: string; issuedAt: number } | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [sessionId, issuedAtStr] = parts;
  const issuedAt = Number(issuedAtStr);
  if (!sessionId || !Number.isFinite(issuedAt) || issuedAt <= 0) {
    return null;
  }
  return { sessionId, issuedAt };
}

export function joinSessionWithQRToken(input: {
  rawToken: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  clientKey?: string;
  nowMs?: number;
}): {
  attempt?: PublicStudentAttempt;
  isNewAttempt?: boolean;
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

  const parsedPayload = parseSignedQRPayload(token);
  if (!parsedPayload) {
    return {
      code: 'QR_INVALID',
      error: 'Invalid classroom QR code. Please scan the live QR code displayed by your teacher.',
      httpStatus: 400,
    };
  }

  const now = input.nowMs ?? Date.now();
  if (parsedPayload.issuedAt > now + 5_000) {
    return {
      code: 'QR_INVALID',
      error: 'Invalid classroom QR timestamp. Please scan the live QR code displayed by your teacher.',
      httpStatus: 400,
    };
  }

  const tokenHash = hashToken(token);
  const record = state.qrTokens.get(tokenHash);
  // Enforce strict 12s limit (10s display + 2s network allowance) from HMAC-signed issuedAt across ALL instances
  const effectiveExpiresAt = record
    ? Math.min(record.expiresAt, parsedPayload.issuedAt + QR_MAX_ACCEPTANCE_MS)
    : parsedPayload.issuedAt + QR_MAX_ACCEPTANCE_MS;

  if (now > effectiveExpiresAt) {
    return {
      code: 'QR_EXPIRED',
      error: 'QR code expired (10s window elapsed). Please scan the latest QR code displayed in your classroom.',
      httpStatus: 410,
    };
  }

  const session = state.sessions.get(parsedPayload.sessionId);
  if (!session) {
    return {
      code: 'SESSION_NOT_FOUND',
      error: 'Classroom session not found. Please ask your teacher to refresh the classroom QR display.',
      httpStatus: 404,
    };
  }

  evaluateSessionAutoRelease(session, now);
  if (session.status === 'Closed') {
    return {
      code: 'SESSION_CLOSED',
      error: 'This classroom examination session has ended and is no longer accepting entries.',
      httpStatus: 403,
    };
  }

  if (session.qrValidAfterMs && parsedPayload.issuedAt < session.qrValidAfterMs) {
    return {
      code: 'QR_EXPIRED',
      error: 'QR code expired. Please scan the latest QR code displayed in your classroom.',
      httpStatus: 410,
    };
  }

  // Record latest scanner for audit; allow classroom students to scan the active rotating QR during its 10s window
  if (record) {
    record.consumedByStudentId = input.studentId;
  }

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
  if (!session.attemptIds.includes(attemptId)) {
    session.attemptIds.push(attemptId);
  }
  const joinLabel = resolveAttemptIdentity(attempt).formatted;
  session.activityLogs.unshift({
    id: `log-${now}-${attemptId}`,
    timestamp: now,
    message: isWaitingMode
      ? `${joinLabel} joined the classroom waiting room via QR.`
      : `${joinLabel} authenticated via classroom QR.`,
  });
  persistBackendState(state);

  return { attempt: toPublicAttempt(attempt, now), isNewAttempt: true };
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
  if (attempt.status === 'submitted') return;

  if (
    attempt.status === 'waiting' &&
    session?.status === 'Live' &&
    session.durationEndAt !== null
  ) {
    const firstQMs =
      (attempt.orderedQuestions[attempt.currentQuestionIndex]?.timeLimitSeconds ?? 60) * 1000;
    attempt.status = 'in_progress';
    attempt.startedAt = session.liveStartedAt ?? now;
    attempt.lastSeenAt = now;
    attempt.examDeadline = session.durationEndAt;
    attempt.questionStartedAt = now;
    attempt.questionDeadline = Math.min(session.durationEndAt, now + firstQMs);
  }

  if (attempt.status === 'waiting') return;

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
    totalQuestions:
      attempt.orderedQuestions.length ||
      attempt.receipt?.totalQuestions ||
      attempt.result?.questionReviews.length ||
      0,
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

  const enrichedReviews =
    matchedAttempt.orderedQuestions.length > 0
      ? matchedAttempt.orderedQuestions.map((q) => {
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
        })
      : matchedAttempt.result.questionReviews;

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

// ============================================================================
// Unified Firebase Firestore Synchronization Layer
// ============================================================================

const FS_SESSIONS_COLLECTION = 'classroomSessions';
const FS_ATTEMPTS_COLLECTION = 'sessionAttempts';
const FS_DELETED_EXAMS_COLLECTION = 'deletedExams';

function mergeSessionIntoState(
  state: BackendState,
  rawSession: StoredClassroomSession,
  rawAttempts: Array<StoredStudentAttempt | null>
): StoredClassroomSession {
  const authoritativeAttemptIds = Array.from(
    new Set(Array.isArray(rawSession.attemptIds) ? rawSession.attemptIds : [])
  );
  const session: StoredClassroomSession = {
    ...rawSession,
    attemptIds: authoritativeAttemptIds,
    activityLogs: Array.isArray(rawSession.activityLogs) ? rawSession.activityLogs : [],
    questions: Array.isArray(rawSession.questions) ? rawSession.questions : [],
    perQuestionSeconds: rawSession.perQuestionSeconds ?? {},
  };

  for (const att of rawAttempts) {
    if (att && att.id) {
      const localAtt = state.attempts.get(att.id);
      if (localAtt && attemptStatusRank(localAtt.status) > attemptStatusRank(att.status)) {
        continue;
      }
      state.attempts.set(att.id, att);
    }
  }

  state.sessions.set(session.id, session);
  state.exams.set(session.exam.id, session.exam);
  for (const q of session.questions) {
    state.questions.set(q.id, q);
  }
  if (session.status !== 'Closed' && !state.deletedExamIds.has(session.exam.id)) {
    state.activeSessionByExamId.set(session.exam.id, session.id);
  } else if (state.activeSessionByExamId.get(session.exam.id) === session.id) {
    state.activeSessionByExamId.delete(session.exam.id);
  }
  return session;
}

function serializeAttemptForFirestore(attempt: StoredStudentAttempt): Record<string, unknown> {
  // Submitted attempts already capture full prompts, answers, explanations, and scores inside result.questionReviews;
  // omit duplicated orderedQuestions snapshots in Firestore to keep documents well under the 1 MiB limit.
  if (attempt.status === 'submitted' && attempt.result && attempt.orderedQuestions.length > 0) {
    return {
      ...attempt,
      orderedQuestions: [],
    } as unknown as Record<string, unknown>;
  }
  return { ...attempt } as unknown as Record<string, unknown>;
}

function serializeSessionForFirestore(session: StoredClassroomSession): Record<string, unknown> {
  const cappedLogs = Array.isArray(session.activityLogs)
    ? session.activityLogs.slice(0, 25)
    : [];
  // Once closed and graded, attempts hold questionReviews, so drop duplicate question bank bloat from Firestore
  const compactQuestions =
    session.status === 'Closed' && session.questions.length > 0 ? [] : session.questions;
  return {
    ...session,
    examId: session.exam.id,
    questions: compactQuestions,
    activityLogs: cappedLogs,
    attemptIds: Array.from(new Set(session.attemptIds)),
  } as unknown as Record<string, unknown>;
}

interface SyncReadCache {
  allSessionsAt: number;
  sessionFullAt: Map<string, number>;
  sessionMetaAt: Map<string, number>;
  attemptsHydrated: Set<string>;
  attemptAt: Map<string, number>;
  attemptSessionId: Map<string, string>;
  inFlight: Map<string, Promise<unknown>>;
}

declare global {
  var __pariksharthiKvCache: SyncReadCache | undefined;
}

const SYNC_ALL_SESSIONS_CACHE_TTL_MS = 10_000;
const SYNC_ALL_SESSIONS_WAITING_CACHE_TTL_MS = 2_000;
const SYNC_SESSION_FULL_CACHE_TTL_MS = 3_000;
const SYNC_WAITING_POLL_CACHE_TTL_MS = 1_000;
const SYNC_SESSION_META_CACHE_TTL_MS = 8_000;
const SYNC_ATTEMPT_CACHE_TTL_MS = 3_000;
const SYNC_WAITING_HEARTBEAT_WRITE_MS = 20_000;
const SYNC_LIVE_HEARTBEAT_WRITE_MS = 10_000;

function getSyncCache(): SyncReadCache {
  if (!globalThis.__pariksharthiKvCache) {
    globalThis.__pariksharthiKvCache = {
      allSessionsAt: 0,
      sessionFullAt: new Map<string, number>(),
      sessionMetaAt: new Map<string, number>(),
      attemptsHydrated: new Set<string>(),
      attemptAt: new Map<string, number>(),
      attemptSessionId: new Map<string, string>(),
      inFlight: new Map<string, Promise<unknown>>(),
    };
  }
  return globalThis.__pariksharthiKvCache;
}

function coalesceSyncRead<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const cache = getSyncCache();
  const existing = cache.inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = loader().finally(() => {
    if (cache.inFlight.get(key) === promise) {
      cache.inFlight.delete(key);
    }
  });
  cache.inFlight.set(key, promise);
  return promise;
}

function invalidateSyncSessionCache(sessionId: string): void {
  const cache = getSyncCache();
  cache.sessionFullAt.delete(sessionId);
  cache.sessionMetaAt.delete(sessionId);
  cache.allSessionsAt = 0;
}

function invalidateSyncAttemptCache(attemptId: string): void {
  const cache = getSyncCache();
  cache.attemptAt.delete(attemptId);
  cache.allSessionsAt = 0;
}

function purgeLocalSession(state: BackendState, sessionId: string): void {
  const cache = getSyncCache();
  const stale = state.sessions.get(sessionId);
  if (stale) {
    for (const aId of stale.attemptIds) {
      state.attempts.delete(aId);
      cache.attemptAt.delete(aId);
      cache.attemptSessionId.delete(aId);
    }
    if (state.activeSessionByExamId.get(stale.exam.id) === stale.id) {
      state.activeSessionByExamId.delete(stale.exam.id);
    }
    state.sessions.delete(sessionId);
  }
  cache.sessionFullAt.delete(sessionId);
  cache.sessionMetaAt.delete(sessionId);
  cache.attemptsHydrated.delete(sessionId);
  cache.allSessionsAt = 0;
}

async function fsDeleteSessionDocs(
  session: StoredClassroomSession,
  options?: { recordDeletedExamId?: string; actorEmail?: string }
): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const cache = getSyncCache();
  invalidateSyncSessionCache(session.id);
  cache.attemptsHydrated.delete(session.id);
  for (const aId of session.attemptIds) {
    cache.attemptAt.delete(aId);
    cache.attemptSessionId.delete(aId);
  }

  const ops: FirestoreBatchWriteOp[] = [
    { type: 'delete', collection: FS_SESSIONS_COLLECTION, docId: session.id },
    ...session.attemptIds.map((aId) => ({
      type: 'delete' as const,
      collection: FS_ATTEMPTS_COLLECTION,
      docId: aId,
    })),
  ];
  if (options?.recordDeletedExamId) {
    ops.push({
      type: 'set',
      collection: FS_DELETED_EXAMS_COLLECTION,
      docId: options.recordDeletedExamId,
      data: {
        examId: options.recordDeletedExamId,
        deletedAt: Date.now(),
        deletedBy: options.actorEmail ?? '',
      },
    });
  }
  await fsBatchWrite(ops);
}

async function fsSyncSessionMetaOnly(
  sessionId: string,
  options?: { force?: boolean }
): Promise<StoredClassroomSession | null> {
  const state = initBackend();
  if (!isFirestoreBackendConfigured()) {
    return state.sessions.get(sessionId) ?? null;
  }

  const cache = getSyncCache();
  const now = Date.now();
  const lastMeta = Math.max(
    cache.sessionMetaAt.get(sessionId) ?? 0,
    cache.sessionFullAt.get(sessionId) ?? 0
  );
  if (
    !options?.force &&
    now - lastMeta < SYNC_SESSION_META_CACHE_TTL_MS &&
    state.sessions.has(sessionId)
  ) {
    return state.sessions.get(sessionId) ?? null;
  }

  return coalesceSyncRead(`sess-meta:${sessionId}`, async () => {
    const res = await fsGetDoc<StoredClassroomSession>(FS_SESSIONS_COLLECTION, sessionId);
    if (!res.ok) {
      return state.sessions.get(sessionId) ?? null;
    }
    if (!res.exists || !res.data) {
      purgeLocalSession(state, sessionId);
      persistBackendState(state);
      return null;
    }

    const parsedSession = res.data;
    const authoritativeAttemptIds = Array.from(
      new Set(Array.isArray(parsedSession.attemptIds) ? parsedSession.attemptIds : [])
    );
    const authoritativeSet = new Set(authoritativeAttemptIds);
    const existing = state.sessions.get(sessionId);
    if (existing) {
      for (const oldId of existing.attemptIds) {
        if (!authoritativeSet.has(oldId)) {
          state.attempts.delete(oldId);
          cache.attemptAt.delete(oldId);
          cache.attemptSessionId.delete(oldId);
        }
      }
    }

    const merged = mergeSessionIntoState(
      state,
      { ...parsedSession, attemptIds: authoritativeAttemptIds },
      []
    );
    merged.attemptIds = authoritativeAttemptIds;
    const mutated = evaluateSessionAutoRelease(merged, Date.now());
    persistBackendState(state);
    cache.sessionMetaAt.set(sessionId, Date.now());

    if (mutated && merged.status === 'Closed') {
      await fsPersistSessionMeta(merged);
    }
    return merged;
  });
}

async function fsSyncSessionAndAttempts(
  sessionId: string,
  options?: { force?: boolean }
): Promise<StoredClassroomSession | null> {
  const state = initBackend();
  if (!isFirestoreBackendConfigured()) {
    return state.sessions.get(sessionId) ?? null;
  }

  const cache = getSyncCache();
  const now = Date.now();
  const lastSync = cache.sessionFullAt.get(sessionId) ?? 0;
  const cachedSession = state.sessions.get(sessionId);
  const fullCacheTtlMs =
    cachedSession?.status === 'Waiting for Students'
      ? SYNC_WAITING_POLL_CACHE_TTL_MS
      : SYNC_SESSION_FULL_CACHE_TTL_MS;
  if (!options?.force && now - lastSync < fullCacheTtlMs && cachedSession) {
    return cachedSession;
  }

  return coalesceSyncRead(`sess-full:${sessionId}`, async () => {
    const sessRes = await fsGetDoc<StoredClassroomSession>(FS_SESSIONS_COLLECTION, sessionId);
    if (!sessRes.ok) {
      return state.sessions.get(sessionId) ?? null;
    }
    if (!sessRes.exists || !sessRes.data) {
      if (state.sessions.has(sessionId)) {
        purgeLocalSession(state, sessionId);
        persistBackendState(state);
      }
      return null;
    }

    const parsedSession = sessRes.data;
    const allAttemptIds = Array.from(
      new Set(Array.isArray(parsedSession.attemptIds) ? parsedSession.attemptIds : [])
    );

    let attemptObjects: Array<StoredStudentAttempt | null> = [];
    let liveAttemptIds = allAttemptIds;
    let attemptsFetchOk = true;

    if (allAttemptIds.length > 0) {
      const batch = await fsBatchGetDocs<StoredStudentAttempt>(
        FS_ATTEMPTS_COLLECTION,
        allAttemptIds
      );
      if (!batch.ok) {
        attemptsFetchOk = false;
      } else {
        const presentIds: string[] = [];
        for (const attId of allAttemptIds) {
          const found = batch.docs.get(attId);
          if (found?.id) {
            presentIds.push(found.id);
            attemptObjects.push(found);
          } else {
            state.attempts.delete(attId);
            cache.attemptAt.delete(attId);
            cache.attemptSessionId.delete(attId);
          }
        }
        liveAttemptIds = presentIds;
      }
    }

    if (attemptsFetchOk) {
      const prevSession = state.sessions.get(sessionId);
      const liveSet = new Set(liveAttemptIds);
      if (prevSession) {
        for (const oldId of prevSession.attemptIds) {
          if (!liveSet.has(oldId)) {
            state.attempts.delete(oldId);
            cache.attemptAt.delete(oldId);
            cache.attemptSessionId.delete(oldId);
          }
        }
      }
    }

    const merged = mergeSessionIntoState(
      state,
      { ...parsedSession, attemptIds: liveAttemptIds },
      attemptObjects
    );
    if (attemptsFetchOk) {
      merged.attemptIds = Array.from(new Set(liveAttemptIds));
      cache.attemptsHydrated.add(sessionId);
    }
    const mutated = evaluateSessionAutoRelease(merged, Date.now());
    persistBackendState(state);

    const syncedAt = Date.now();
    if (attemptsFetchOk) {
      cache.sessionFullAt.set(sessionId, syncedAt);
    }
    cache.sessionMetaAt.set(sessionId, syncedAt);
    for (const att of attemptObjects) {
      if (att?.id) {
        cache.attemptAt.set(att.id, syncedAt);
        cache.attemptSessionId.set(att.id, sessionId);
      }
    }

    if (mutated && merged.status === 'Closed') {
      const attList = merged.attemptIds
        .map((id) => state.attempts.get(id))
        .filter((a): a is StoredStudentAttempt => Boolean(a));
      await fsPersistSessionWithAttempts(merged, attList);
    }
    return merged;
  });
}

async function fsHydrateAllSessions(options?: { force?: boolean }): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const state = initBackend();
  const cache = getSyncCache();
  const now = Date.now();
  const hasWaitingSession = Array.from(state.sessions.values()).some(
    (s) => s.status === 'Waiting for Students'
  );
  const allSessionsTtlMs = hasWaitingSession
    ? SYNC_ALL_SESSIONS_WAITING_CACHE_TTL_MS
    : SYNC_ALL_SESSIONS_CACHE_TTL_MS;
  if (!options?.force && now - cache.allSessionsAt < allSessionsTtlMs) {
    return;
  }

  return coalesceSyncRead('all-sessions', async () => {
    const [sessionsRes, deletedRes] = await Promise.all([
      fsListCollection<StoredClassroomSession>(FS_SESSIONS_COLLECTION),
      fsListCollection<{ examId?: string }>(FS_DELETED_EXAMS_COLLECTION),
    ]);

    if (!sessionsRes.ok) {
      return;
    }

    if (deletedRes.ok) {
      for (const doc of deletedRes.docs) {
        const deletedId = (doc.data?.examId || doc.id || '').trim();
        if (deletedId) state.deletedExamIds.add(deletedId);
      }
    }

    const authoritativeEntries: StoredClassroomSession[] = [];
    const authoritativeIds = new Set<string>();
    const allAttemptIdSet = new Set<string>();

    for (const entry of sessionsRes.docs) {
      const sess = entry.data;
      if (!sess?.id || !sess?.exam?.id) continue;
      if (state.deletedExamIds.has(sess.exam.id)) {
        continue;
      }
      authoritativeEntries.push(sess);
      authoritativeIds.add(sess.id);
      if (Array.isArray(sess.attemptIds)) {
        for (const aId of sess.attemptIds) {
          if (typeof aId === 'string' && aId) allAttemptIdSet.add(aId);
        }
      }
    }

    // Prune any stale local sessions that are no longer in Firestore or belong to deleted exams
    for (const localId of Array.from(state.sessions.keys())) {
      if (!authoritativeIds.has(localId)) {
        purgeLocalSession(state, localId);
      }
    }

    const attemptIdList = Array.from(allAttemptIdSet);
    let attemptsFetchOk = true;
    const attemptsById = new Map<string, StoredStudentAttempt>();

    if (attemptIdList.length > 0) {
      const batch = await fsBatchGetDocs<StoredStudentAttempt>(
        FS_ATTEMPTS_COLLECTION,
        attemptIdList
      );
      if (!batch.ok) {
        attemptsFetchOk = false;
      } else {
        for (const [id, att] of batch.docs.entries()) {
          if (att?.id) attemptsById.set(id, att);
        }
      }
    }

    const syncedAt = Date.now();
    const autoClosedSessions: StoredClassroomSession[] = [];
    for (const sess of authoritativeEntries) {
      const rawIds = Array.from(
        new Set(Array.isArray(sess.attemptIds) ? sess.attemptIds : [])
      );
      const liveIds = attemptsFetchOk
        ? rawIds.filter((aId) => attemptsById.has(aId))
        : rawIds;
      const attObjs = liveIds.map((aId) => attemptsById.get(aId) ?? null);
      if (attemptsFetchOk) {
        const liveSet = new Set(liveIds);
        const prevSess = state.sessions.get(sess.id);
        if (prevSess) {
          for (const oldId of prevSess.attemptIds) {
            if (!liveSet.has(oldId)) {
              state.attempts.delete(oldId);
              cache.attemptAt.delete(oldId);
              cache.attemptSessionId.delete(oldId);
            }
          }
        }
      }
      const merged = mergeSessionIntoState(
        state,
        { ...sess, attemptIds: liveIds },
        attObjs
      );
      if (attemptsFetchOk) {
        merged.attemptIds = Array.from(new Set(liveIds));
        cache.sessionFullAt.set(merged.id, syncedAt);
        cache.attemptsHydrated.add(merged.id);
      }
      cache.sessionMetaAt.set(merged.id, syncedAt);
      for (const att of attObjs) {
        if (att?.id) {
          cache.attemptAt.set(att.id, syncedAt);
          cache.attemptSessionId.set(att.id, merged.id);
        }
      }
      if (evaluateSessionAutoRelease(merged, syncedAt) && merged.status === 'Closed') {
        autoClosedSessions.push(merged);
      }
    }

    persistBackendState(state);
    cache.allSessionsAt = syncedAt;

    if (autoClosedSessions.length > 0) {
      const ops: FirestoreBatchWriteOp[] = [];
      for (const closed of autoClosedSessions) {
        ops.push({
          type: 'set',
          collection: FS_SESSIONS_COLLECTION,
          docId: closed.id,
          data: serializeSessionForFirestore(closed),
        });
        for (const aId of closed.attemptIds) {
          const att = state.attempts.get(aId);
          if (att) {
            ops.push({
              type: 'set',
              collection: FS_ATTEMPTS_COLLECTION,
              docId: att.id,
              data: serializeAttemptForFirestore(att),
            });
          }
        }
      }
      await fsBatchWrite(ops);
    }
  });
}

async function fsHydrateAttemptAndSession(
  attemptId: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const state = initBackend();
  const cache = getSyncCache();
  const now = Date.now();
  const cachedAttempt = state.attempts.get(attemptId);
  const knownSessionId =
    cache.attemptSessionId.get(attemptId) ?? cachedAttempt?.sessionId;
  const lastAttemptSync = cache.attemptAt.get(attemptId) ?? 0;
  const isWaitingCached = cachedAttempt?.status === 'waiting';
  const attemptCacheTtlMs = isWaitingCached
    ? SYNC_WAITING_POLL_CACHE_TTL_MS
    : SYNC_ATTEMPT_CACHE_TTL_MS;

  if (
    !options?.force &&
    now - lastAttemptSync < attemptCacheTtlMs &&
    cachedAttempt &&
    knownSessionId &&
    state.sessions.has(knownSessionId)
  ) {
    return;
  }

  return coalesceSyncRead(`att:${attemptId}`, async () => {
    // While waiting in lobby, check ONLY the session doc first (1 Firestore read instead of 2).
    // The moment faculty clicks Start Live or closes the session, fetch the fresh attempt too.
    let loadedSession: StoredClassroomSession | null = null;
    if (!options?.force && isWaitingCached && knownSessionId) {
      const sessRes = await fsGetDoc<StoredClassroomSession>(
        FS_SESSIONS_COLLECTION,
        knownSessionId
      );
      if (sessRes.ok && sessRes.exists && sessRes.data) {
        loadedSession = sessRes.data;
        state.sessions.set(loadedSession.id, loadedSession);
        state.exams.set(loadedSession.exam.id, loadedSession.exam);
        if (loadedSession.status !== 'Closed') {
          state.activeSessionByExamId.set(loadedSession.exam.id, loadedSession.id);
        } else if (state.activeSessionByExamId.get(loadedSession.exam.id) === loadedSession.id) {
          state.activeSessionByExamId.delete(loadedSession.exam.id);
        }
        cache.sessionMetaAt.set(loadedSession.id, Date.now());
        if (loadedSession.status === 'Waiting for Students') {
          cache.attemptAt.set(attemptId, Date.now());
          return;
        }
      }
    }

    const attRes = await fsGetDoc<StoredStudentAttempt>(FS_ATTEMPTS_COLLECTION, attemptId);
    if (!attRes.ok || !attRes.exists || !attRes.data?.id) {
      return;
    }
    const att = attRes.data;
    const localAtt = state.attempts.get(att.id);
    if (localAtt && attemptStatusRank(localAtt.status) > attemptStatusRank(att.status)) {
      cache.attemptSessionId.set(localAtt.id, localAtt.sessionId);
    } else {
      state.attempts.set(att.id, att);
      cache.attemptSessionId.set(att.id, att.sessionId);
    }

    if (!loadedSession || loadedSession.id !== att.sessionId) {
      const sessRes = await fsGetDoc<StoredClassroomSession>(
        FS_SESSIONS_COLLECTION,
        att.sessionId
      );
      if (sessRes.ok && sessRes.exists && sessRes.data) {
        loadedSession = sessRes.data;
      }
    }

    if (loadedSession) {
      if (!loadedSession.attemptIds.includes(att.id)) {
        loadedSession.attemptIds.push(att.id);
      }
      state.sessions.set(loadedSession.id, loadedSession);
      state.exams.set(loadedSession.exam.id, loadedSession.exam);
      if (loadedSession.status !== 'Closed') {
        state.activeSessionByExamId.set(loadedSession.exam.id, loadedSession.id);
      } else if (state.activeSessionByExamId.get(loadedSession.exam.id) === loadedSession.id) {
        state.activeSessionByExamId.delete(loadedSession.exam.id);
      }
      cache.sessionMetaAt.set(loadedSession.id, Date.now());
    }
    cache.attemptAt.set(attemptId, Date.now());
  });
}

async function fsPersistSessionMeta(session: StoredClassroomSession): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  invalidateSyncSessionCache(session.id);
  await fsSetDoc(FS_SESSIONS_COLLECTION, session.id, serializeSessionForFirestore(session));
  getSyncCache().sessionMetaAt.set(session.id, Date.now());
}

async function fsPersistSessionWithAttempts(
  session: StoredClassroomSession,
  attempts: StoredStudentAttempt[]
): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  invalidateSyncSessionCache(session.id);
  const cache = getSyncCache();
  const ops: FirestoreBatchWriteOp[] = [
    {
      type: 'set',
      collection: FS_SESSIONS_COLLECTION,
      docId: session.id,
      data: serializeSessionForFirestore(session),
    },
  ];
  for (const att of attempts) {
    cache.attemptAt.delete(att.id);
    ops.push({
      type: 'set',
      collection: FS_ATTEMPTS_COLLECTION,
      docId: att.id,
      data: serializeAttemptForFirestore(att),
    });
  }
  await fsBatchWrite(ops);
  const ts = Date.now();
  cache.sessionMetaAt.set(session.id, ts);
  cache.sessionFullAt.set(session.id, ts);
}

async function fsPersistSingleAttempt(attempt: StoredStudentAttempt): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  invalidateSyncAttemptCache(attempt.id);
  await fsSetDoc(
    FS_ATTEMPTS_COLLECTION,
    attempt.id,
    serializeAttemptForFirestore(attempt)
  );
  const cache = getSyncCache();
  cache.attemptAt.set(attempt.id, Date.now());
  cache.attemptSessionId.set(attempt.id, attempt.sessionId);
}

export async function listDeletedExamIdsAsync(options?: {
  force?: boolean;
}): Promise<string[]> {
  await fsHydrateAllSessions({ force: options?.force });
  return listDeletedExamIds();
}

export async function listClassroomSessionsAsync(options?: {
  teacherEmail?: string;
  includeAll?: boolean;
  force?: boolean;
}): Promise<PublicClassroomSession[]> {
  await fsHydrateAllSessions({ force: options?.force });
  return listClassroomSessions(options);
}

export async function getClassroomSessionDetailsAsync(sessionId: string): Promise<{
  session: PublicClassroomSession;
  liveStudents: LiveSessionStudent[];
  results: StudentExamResult[];
  activityLogs: Array<{ id: string; timestamp: number; message: string }>;
} | null> {
  await fsSyncSessionAndAttempts(sessionId);
  return getClassroomSessionDetails(sessionId);
}

export async function createOrStartClassroomSessionAsync(input: {
  exam?: Examination;
  questions?: Question[];
  examId?: string;
  preferredSessionId?: string;
  teacherName?: string;
  teacherEmail?: string;
  status?: ClassroomSessionStatus;
}): Promise<{ session?: PublicClassroomSession; error?: string }> {
  const targetExamId = input.exam?.id ?? input.examId;
  if (input.preferredSessionId) {
    await fsSyncSessionAndAttempts(input.preferredSessionId, { force: true });
  }
  if (isFirestoreBackendConfigured() && targetExamId) {
    const localCheck = initBackend();
    const hasLocalActive =
      localCheck.activeSessionByExamId.has(targetExamId) ||
      Array.from(localCheck.sessions.values()).some(
        (s) => s.exam.id === targetExamId && s.status !== 'Closed'
      );
    if (!hasLocalActive) {
      await fsHydrateAllSessions({ force: true });
    }
  }
  const result = createOrStartClassroomSession(input);
  if (result.session) {
    const state = initBackend();
    const stored = state.sessions.get(result.session.id);
    if (stored) {
      const ops: FirestoreBatchWriteOp[] = [
        {
          type: 'set',
          collection: FS_SESSIONS_COLLECTION,
          docId: stored.id,
          data: serializeSessionForFirestore(stored),
        },
      ];
      if (input.exam?.id) {
        ops.push({
          type: 'delete',
          collection: FS_DELETED_EXAMS_COLLECTION,
          docId: input.exam.id,
        });
      }
      if (isFirestoreBackendConfigured()) {
        await fsBatchWrite(ops);
        getSyncCache().sessionMetaAt.set(stored.id, Date.now());
      }
    }
  }
  return result;
}

export async function updateClassroomSessionStatusAsync(
  sessionId: string,
  nextStatus: ClassroomSessionStatus
): Promise<{ session?: PublicClassroomSession; error?: string }> {
  if (nextStatus === 'Closed') {
    await fsHydrateAllSessions({ force: true });
  } else {
    await fsSyncSessionAndAttempts(sessionId, { force: true });
  }
  const result = updateClassroomSessionStatus(sessionId, nextStatus);
  if (result.session) {
    const state = initBackend();
    const stored = state.sessions.get(sessionId);
    if (stored) {
      const siblings =
        nextStatus === 'Closed'
          ? Array.from(state.sessions.values()).filter(
              (s) => s.id !== sessionId && s.exam.id === stored.exam.id
            )
          : [];
      const toWrite = [stored, ...siblings];
      if (isFirestoreBackendConfigured()) {
        const ops: FirestoreBatchWriteOp[] = [];
        for (const sess of toWrite) {
          invalidateSyncSessionCache(sess.id);
          ops.push({
            type: 'set',
            collection: FS_SESSIONS_COLLECTION,
            docId: sess.id,
            data: serializeSessionForFirestore(sess),
          });
          for (const aId of sess.attemptIds) {
            const att = state.attempts.get(aId);
            if (att) {
              getSyncCache().attemptAt.delete(att.id);
              ops.push({
                type: 'set',
                collection: FS_ATTEMPTS_COLLECTION,
                docId: att.id,
                data: serializeAttemptForFirestore(att),
              });
            }
          }
        }
        await fsBatchWrite(ops);
      }
    }
  }
  return result;
}

export async function deleteClassroomSessionsByExamIdAsync(input: {
  examId?: string;
  sessionId?: string;
  actorEmail?: string;
  isAdmin?: boolean;
}): Promise<{ deletedCount: number; error?: string; httpStatus?: number }> {
  await fsHydrateAllSessions({ force: true });
  const state = initBackend();
  const matchingSessions = Array.from(state.sessions.values()).filter(
    (s) =>
      (input.sessionId && s.id === input.sessionId) ||
      (input.examId && s.exam.id === input.examId)
  );
  const tombstonedExamIds = new Set<string>();
  if (input.examId) tombstonedExamIds.add(input.examId);
  for (const s of matchingSessions) {
    tombstonedExamIds.add(s.exam.id);
  }

  const result = deleteClassroomSessionsByExamId(input);
  if (!result.error && isFirestoreBackendConfigured()) {
    const ops: FirestoreBatchWriteOp[] = [];
    for (const s of matchingSessions) {
      invalidateSyncSessionCache(s.id);
      getSyncCache().attemptsHydrated.delete(s.id);
      ops.push({ type: 'delete', collection: FS_SESSIONS_COLLECTION, docId: s.id });
      for (const aId of s.attemptIds) {
        getSyncCache().attemptAt.delete(aId);
        getSyncCache().attemptSessionId.delete(aId);
        ops.push({ type: 'delete', collection: FS_ATTEMPTS_COLLECTION, docId: aId });
      }
    }
    for (const delExamId of tombstonedExamIds) {
      ops.push({
        type: 'set',
        collection: FS_DELETED_EXAMS_COLLECTION,
        docId: delExamId,
        data: {
          examId: delExamId,
          deletedAt: Date.now(),
          deletedBy: input.actorEmail ?? '',
        },
      });
    }
    await fsBatchWrite(ops);
  }
  return result;
}

export async function cleanupClosedClassroomSessionsAsync(input: {
  actorEmail?: string;
  isAdmin?: boolean;
}): Promise<{ clearedSessions: number; clearedAttempts: number }> {
  await fsHydrateAllSessions({ force: true });
  const state = initBackend();
  const normalizedActor = input.actorEmail?.trim().toLowerCase() ?? '';
  const now = Date.now();

  const targets: StoredClassroomSession[] = [];
  for (const session of state.sessions.values()) {
    evaluateSessionAutoRelease(session, now);
    if (session.status !== 'Closed') continue;
    if (!input.isAdmin && session.teacherEmail) {
      if (session.teacherEmail.trim().toLowerCase() !== normalizedActor) continue;
    }
    targets.push(session);
  }

  let clearedAttempts = 0;
  for (const session of targets) {
    clearedAttempts += session.attemptIds.length;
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
    await fsDeleteSessionDocs(session);
  }

  if (targets.length > 0) {
    persistBackendState(state);
  }

  return { clearedSessions: targets.length, clearedAttempts };
}

export async function stopClassroomSessionEarlyAsync(sessionId: string): Promise<{
  session?: PublicClassroomSession;
  liveStudents?: LiveSessionStudent[];
  activityLogs?: Array<{ id: string; timestamp: number; message: string }>;
  error?: string;
}> {
  // Hydrate ALL sessions first so any duplicate active sessions for the same examId are closed together.
  await fsHydrateAllSessions({ force: true });
  const result = stopClassroomSessionEarly(sessionId);
  if (!result.error && result.session && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const closedList = result.closedSessions ?? [state.sessions.get(sessionId)].filter((s): s is StoredClassroomSession => Boolean(s));
    const ops: FirestoreBatchWriteOp[] = [];
    for (const sess of closedList) {
      invalidateSyncSessionCache(sess.id);
      ops.push({
        type: 'set',
        collection: FS_SESSIONS_COLLECTION,
        docId: sess.id,
        data: serializeSessionForFirestore(sess),
      });
      for (const aId of sess.attemptIds) {
        const att = state.attempts.get(aId);
        if (att) {
          getSyncCache().attemptAt.delete(att.id);
          ops.push({
            type: 'set',
            collection: FS_ATTEMPTS_COLLECTION,
            docId: att.id,
            data: serializeAttemptForFirestore(att),
          });
        }
      }
    }
    await fsBatchWrite(ops);
  }
  return {
    session: result.session,
    liveStudents: result.liveStudents,
    activityLogs: result.activityLogs,
    error: result.error,
  };
}

export async function toggleSessionResultsPublishedAsync(
  sessionId: string,
  published: boolean
): Promise<PublicClassroomSession | null> {
  await fsSyncSessionAndAttempts(sessionId, { force: true });
  const updated = toggleSessionResultsPublished(sessionId, published);
  if (updated) {
    const state = initBackend();
    const stored = state.sessions.get(sessionId);
    if (stored) {
      const attList = stored.attemptIds
        .map((id) => state.attempts.get(id))
        .filter((a): a is StoredStudentAttempt => Boolean(a));
      await fsPersistSessionWithAttempts(stored, attList);
    }
  }
  return updated;
}

export async function updateSessionAutoReleaseAsync(
  sessionId: string,
  enabled: boolean
): Promise<PublicClassroomSession | null> {
  await fsSyncSessionAndAttempts(sessionId, { force: true });
  const updated = updateSessionAutoRelease(sessionId, enabled);
  if (updated) {
    const state = initBackend();
    const stored = state.sessions.get(sessionId);
    if (stored) {
      const attList = stored.attemptIds
        .map((id) => state.attempts.get(id))
        .filter((a): a is StoredStudentAttempt => Boolean(a));
      await fsPersistSessionWithAttempts(stored, attList);
    }
  }
  return updated;
}

export async function getSessionOwnerMetaAsync(sessionId: string): Promise<{
  id: string;
  teacherEmail?: string;
  status: ClassroomSessionStatus;
} | null> {
  const sess = await fsSyncSessionMetaOnly(sessionId);
  if (!sess) return null;
  return {
    id: sess.id,
    teacherEmail: sess.teacherEmail,
    status: sess.status,
  };
}

export async function issueDynamicQRTokenAsync(
  sessionId: string,
  options?: { manualRefresh?: boolean; nowMs?: number }
): Promise<{
  token?: string;
  expiresAt?: number;
  serverNow?: number;
  ttlSeconds?: number;
  session?: PublicClassroomSession;
  error?: string;
}> {
  // Always sync authoritative session + attempts on every QR refresh (both auto and manual)
  // so joined, waiting, and submitted counts update instantaneously on every single QR cycle.
  await fsSyncSessionAndAttempts(sessionId, { force: true });
  const res = issueDynamicQRToken(sessionId, options);
  if (options?.manualRefresh && res.session) {
    const state = initBackend();
    const stored = state.sessions.get(sessionId);
    if (stored) {
      await fsPersistSessionMeta(stored);
    }
  }
  return res;
}

export async function joinSessionWithQRTokenAsync(input: {
  rawToken: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  clientKey?: string;
  nowMs?: number;
}): Promise<{
  attempt?: PublicStudentAttempt;
  error?: string;
  code?: string;
  httpStatus?: number;
}> {
  const token = extractQRToken(input.rawToken);
  if (token) {
    const parsed = parseSignedQRPayload(token);
    if (parsed?.sessionId) {
      await fsSyncSessionAndAttempts(parsed.sessionId, { force: true });
    }
  }

  const res = joinSessionWithQRToken(input);
  if (res.attempt) {
    const state = initBackend();
    const storedAttempt = state.attempts.get(res.attempt.id);
    if (storedAttempt) {
      await fsPersistSingleAttempt(storedAttempt);
    }
    if (res.isNewAttempt) {
      const storedSession = state.sessions.get(res.attempt.sessionId);
      if (storedSession) {
        await fsPersistSessionMeta(storedSession);
      }
    }
  }
  return res;
}

export async function getAttemptStateAsync(
  attemptId: string
): Promise<PublicStudentAttempt | null> {
  const state = initBackend();
  await fsHydrateAttemptAndSession(attemptId);
  const hydratedBeforeSync = state.attempts.get(attemptId);
  const seenBeforeSync = hydratedBeforeSync?.lastSeenAt ?? 0;
  const statusBeforeSync = hydratedBeforeSync?.status;

  const result = getAttemptState(attemptId);
  if (result && isFirestoreBackendConfigured()) {
    const after = state.attempts.get(attemptId);
    const heartbeatThresholdMs =
      after?.status === 'waiting'
        ? SYNC_WAITING_HEARTBEAT_WRITE_MS
        : SYNC_LIVE_HEARTBEAT_WRITE_MS;
    const transitionedToSubmitted =
      after?.status === 'submitted' && statusBeforeSync !== 'submitted';
    const transitionedStatus =
      Boolean(after && statusBeforeSync && after.status !== statusBeforeSync);
    const heartbeatDue =
      Boolean(
        after &&
          after.status !== 'submitted' &&
          after.lastSeenAt - seenBeforeSync >= heartbeatThresholdMs
      );
    if (after && (transitionedToSubmitted || transitionedStatus || heartbeatDue)) {
      await fsPersistSingleAttempt(after);
    }
  }
  return result;
}

export async function leaveWaitingAttemptAsync(attemptId: string): Promise<{
  ok?: boolean;
  sessionId?: string;
  joinedCount?: number;
  waitingCount?: number;
  error?: string;
  httpStatus?: number;
}> {
  await fsHydrateAttemptAndSession(attemptId, { force: true });
  const state = initBackend();
  const attempt = state.attempts.get(attemptId);
  if (!attempt) {
    return { error: 'Examination attempt not found.', httpStatus: 404 };
  }
  const sessionId = attempt.sessionId;
  await fsSyncSessionAndAttempts(sessionId, { force: true });

  const freshAttempt = state.attempts.get(attemptId);
  const session = state.sessions.get(sessionId);
  if (!freshAttempt) {
    return { error: 'Examination attempt not found.', httpStatus: 404 };
  }
  if (!session) {
    state.attempts.delete(attemptId);
    invalidateSyncAttemptCache(attemptId);
    persistBackendState(state);
    if (isFirestoreBackendConfigured()) {
      await fsDeleteDoc(FS_ATTEMPTS_COLLECTION, attemptId);
    }
    return { ok: true, sessionId, joinedCount: 0, waitingCount: 0 };
  }

  evaluateSessionAutoRelease(session, Date.now());
  if (freshAttempt.status !== 'waiting' || session.status !== 'Waiting for Students') {
    return {
      error: 'Cannot leave the lobby because the examination has already started or ended.',
      httpStatus: 409,
    };
  }

  const identityLabel = resolveAttemptIdentity(freshAttempt).formatted;
  state.attempts.delete(attemptId);
  session.attemptIds = session.attemptIds.filter((id) => id !== attemptId);
  session.activityLogs.unshift({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    message: `${identityLabel} left the waiting lobby.`,
  });
  persistBackendState(state);

  invalidateSyncAttemptCache(attemptId);
  getSyncCache().attemptSessionId.delete(attemptId);
  invalidateSyncSessionCache(sessionId);

  if (isFirestoreBackendConfigured()) {
    await fsBatchWrite([
      { type: 'delete', collection: FS_ATTEMPTS_COLLECTION, docId: attemptId },
      {
        type: 'set',
        collection: FS_SESSIONS_COLLECTION,
        docId: session.id,
        data: serializeSessionForFirestore(session),
      },
    ]);
  }

  const updated = toPublicSession(session);
  return {
    ok: true,
    sessionId,
    joinedCount: updated.joinedCount,
    waitingCount: updated.waitingCount,
  };
}

export async function markAttemptEnteredFullscreenAsync(attemptId: string): Promise<{
  attempt?: PublicStudentAttempt;
  joinedCount?: number;
  waitingCount?: number;
  error?: string;
  httpStatus?: number;
}> {
  await fsHydrateAttemptAndSession(attemptId, { force: true });
  const state = initBackend();
  const attempt = state.attempts.get(attemptId);
  if (!attempt) {
    return { error: 'Examination attempt not found.', httpStatus: 404 };
  }
  const session = state.sessions.get(attempt.sessionId);
  const now = Date.now();
  if (session) {
    syncAttemptTimersInternal(attempt, session, now);
  }
  if (attempt.status === 'waiting') {
    return {
      attempt: toPublicAttempt(attempt, now),
      error: 'Examination has not started yet.',
      httpStatus: 409,
    };
  }
  const firstEntry = !attempt.enteredFullscreenAt;
  if (firstEntry) {
    attempt.enteredFullscreenAt = now;
  }
  attempt.lastSeenAt = now;
  if (firstEntry && session && attempt.status === 'in_progress') {
    const identityLabel = resolveAttemptIdentity(attempt).formatted;
    session.activityLogs.unshift({
      id: `log-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      message: `${identityLabel} entered the exam in fullscreen.`,
    });
  }
  persistBackendState(state);
  invalidateSyncAttemptCache(attemptId);
  if (session) {
    invalidateSyncSessionCache(session.id);
  }
  if (isFirestoreBackendConfigured()) {
    if (firstEntry && session) {
      await fsBatchWrite([
        {
          type: 'set',
          collection: FS_ATTEMPTS_COLLECTION,
          docId: attempt.id,
          data: serializeAttemptForFirestore(attempt),
        },
        {
          type: 'set',
          collection: FS_SESSIONS_COLLECTION,
          docId: session.id,
          data: serializeSessionForFirestore(session),
        },
      ]);
    } else {
      await fsPersistSingleAttempt(attempt);
    }
  }
  const updatedSession = session ? toPublicSession(session) : null;
  return {
    attempt: toPublicAttempt(attempt, now),
    joinedCount: updatedSession?.joinedCount,
    waitingCount: updatedSession?.waitingCount,
  };
}

export async function handleAttemptActionAsync(input: {
  attemptId: string;
  questionId?: string;
  selectedDisplayIndices?: number[];
  action: 'save' | 'next' | 'timeout' | 'tab_warning' | 'violation';
  violationType?: AntiCheatViolationType;
  violationDetail?: string;
}): Promise<{ attempt?: PublicStudentAttempt; error?: string; httpStatus?: number }> {
  await fsHydrateAttemptAndSession(input.attemptId, { force: true });
  const res = handleAttemptAction(input);
  if (res.attempt && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const stored = state.attempts.get(input.attemptId);
    if (stored) {
      await fsPersistSingleAttempt(stored);
    }
  }
  return res;
}

export async function submitAttemptExplicitlyAsync(
  attemptId: string,
  lastAnswer?: { questionId?: string; selectedDisplayIndices?: number[] }
): Promise<{
  attempt?: PublicStudentAttempt;
  error?: string;
  httpStatus?: number;
}> {
  await fsHydrateAttemptAndSession(attemptId, { force: true });
  const res = submitAttemptExplicitly(attemptId, lastAnswer);
  if (res.attempt && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const stored = state.attempts.get(attemptId);
    if (stored) {
      await fsPersistSingleAttempt(stored);
    }
  }
  return res;
}

export async function performTeacherAttemptActionAsync(input: {
  sessionId: string;
  attemptId?: string;
  studentId?: string;
  action: 'clear_flags' | 'send_warning' | 'force_submit';
  message?: string;
}): Promise<{ ok?: boolean; error?: string; httpStatus?: number }> {
  await fsSyncSessionAndAttempts(input.sessionId, { force: true });
  const res = performTeacherAttemptAction(input);
  if (res.ok && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const sess = state.sessions.get(input.sessionId);
    if (sess) {
      const target = input.attemptId
        ? state.attempts.get(input.attemptId)
        : sess.attemptIds
            .map((id) => state.attempts.get(id))
            .find((a) => a && a.studentId === input.studentId);
      if (target) {
        await fsPersistSessionWithAttempts(sess, [target]);
      } else {
        await fsPersistSessionMeta(sess);
      }
    }
  }
  return res;
}

export async function listPublishedResultsForStudentAsync(
  query?: string | StudentLookupQuery
): Promise<StudentPublishedResultItem[]> {
  await fsHydrateAllSessions();
  return listPublishedResultsForStudent(query);
}

export async function listStudentAttemptHistoryAsync(
  query?: string | StudentLookupQuery
): Promise<StudentHistoryRecord[]> {
  await fsHydrateAllSessions();
  return listStudentAttemptHistory(query);
}

export async function getTeacherStudentResultDetailAsync(input: {
  idOrStudentId: string;
  examId?: string;
  sessionId?: string;
}) {
  if (input.sessionId) {
    await fsSyncSessionAndAttempts(input.sessionId);
  } else {
    await fsHydrateAllSessions();
  }
  return getTeacherStudentResultDetail(input);
}

export async function updateTeacherStudentResultEvaluationAsync(input: {
  idOrStudentId: string;
  examId?: string;
  sessionId?: string;
  teacherFeedback: string;
  updatedMarks?: Record<string, number>;
}) {
  if (input.sessionId) {
    await fsSyncSessionAndAttempts(input.sessionId);
  } else {
    await fsHydrateAllSessions();
  }
  const res = updateTeacherStudentResultEvaluation(input);
  if (res.ok && res.result?.sessionId && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const sess = state.sessions.get(res.result.sessionId);
    if (sess) {
      const attList = sess.attemptIds
        .map((id) => state.attempts.get(id))
        .filter((a): a is StoredStudentAttempt => Boolean(a));
      await fsPersistSessionWithAttempts(sess, attList);
    }
  }
  return res;
}

export async function syncStudentIdentityInExamBackendAsync(input: {
  studentId: string;
  studentName?: string;
  rollNo?: string;
}): Promise<number> {
  await fsHydrateAllSessions();
  const count = syncStudentIdentityInExamBackend(input);
  if (count > 0 && isFirestoreBackendConfigured()) {
    const state = initBackend();
    const updatedAttempts = Array.from(state.attempts.values()).filter(
      (a) => a.studentId === input.studentId.trim()
    );
    if (updatedAttempts.length > 0) {
      await fsBatchWrite(
        updatedAttempts.map((a) => ({
          type: 'set' as const,
          collection: FS_ATTEMPTS_COLLECTION,
          docId: a.id,
          data: serializeAttemptForFirestore(a),
        }))
      );
    }
  }
  return count;
}
