import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupClosedClassroomSessionsAsync,
  createOrStartClassroomSession,
  createOrStartClassroomSessionAsync,
  deleteClassroomSessionsByExamId,
  deleteClassroomSessionsByExamIdAsync,
  getAttemptStateAsync,
  getClassroomSessionDetails,
  getClassroomSessionDetailsAsync,
  getSessionOwnerMetaAsync,
  getTeacherStudentResultDetail,
  issueDynamicQRToken,
  issueDynamicQRTokenAsync,
  joinSessionWithQRToken,
  joinSessionWithQRTokenAsync,
  leaveWaitingAttemptAsync,
  listClassroomSessionsAsync,
  listPublishedResultsForStudent,
  listPublishedResultsForStudentAsync,
  listStudentAttemptHistory,
  resetExamBackendForTests,
  stopClassroomSessionEarlyAsync,
  submitAttemptExplicitly,
  submitAttemptExplicitlyAsync,
  syncStudentIdentityInExamBackend,
  toggleSessionResultsPublished,
  toggleSessionResultsPublishedAsync,
  updateClassroomSessionStatus,
  updateClassroomSessionStatusAsync,
} from './exam-backend';
import {
  registerStudentAccountPersistent,
  resetAuthStoreForTests,
  updateAuthenticatedUserProfile,
} from './auth-backend';
import type { Examination, Question } from './types';

function makeTempExamStoreName() {
  return `test-exam-backend-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`;
}

function cleanupExamTestFiles(fileName: string) {
  const workspacePath = path.resolve(process.cwd(), '.pariksharthi-data', fileName);
  const tmpPath = path.resolve(os.tmpdir(), `pariksharthi-exam-${fileName}`);
  for (const p of [workspacePath, tmpPath]) {
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore cleanup errors
    }
  }
}

function buildSampleExamAndQuestions(): { exam: Examination; questions: Question[] } {
  const questions: Question[] = [
    {
      id: 'q-test-1',
      examId: 'exam-persist-1',
      subject: 'Computer Science',
      subjectCode: 'CS301',
      topic: 'Algorithms',
      type: 'Single MCQ',
      difficulty: 'Medium',
      marks: 2,
      timeLimitSeconds: 60,
      text: 'Which data structure uses FIFO order?',
      options: ['Queue', 'Stack', 'Tree', 'Graph'],
      correctIndices: [0],
    },
  ];
  const exam: Examination = {
    id: 'exam-persist-1',
    slug: 'algorithms-mid-term',
    title: 'Algorithms Mid-Term',
    subject: 'Computer Science',
    subjectCode: 'CS301',
    courseClass: 'B.Tech CSE',
    description: 'Verification exam',
    dateLabel: 'Today',
    isoDate: '2026-12-17',
    timeLabel: '10:00 AM',
    durationMinutes: 10,
    totalMarks: 2,
    passingMarks: 1,
    enrolledCount: 0,
    status: 'Live',
    questionIds: ['q-test-1'],
    randomizeQuestions: false,
    randomizeOptions: false,
    negativeMarking: false,
    negativeMarksValue: 0,
    maxTabWarnings: 3,
    autoSubmitOnTimeout: true,
    requireFullscreen: true,
    detectOverlayBlur: true,
    blockCopySelection: true,
    showStudentWatermark: true,
    autoSubmitOnMaxWarnings: true,
    resultsPublished: false,
    rules: ['No tab switching'],
  };
  return { exam, questions };
}

test('classroom session and QR token issuance persist across full server memory resets', () => {
  const storeName = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeName;
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = createOrStartClassroomSession({
      exam,
      questions,
      teacherName: 'Prof. Test',
      teacherEmail: 'prof_test@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    assert.ok(created.session?.id);
    const sessionId = created.session.id;

    const firstQr = issueDynamicQRToken(sessionId);
    assert.ok(firstQr.token, 'expected initial QR token');
    assert.equal(firstQr.error, undefined);

    // Simulate Next.js worker reload / server restart wiping in-memory state
    resetExamBackendForTests();

    const detailsAfterReload = getClassroomSessionDetails(sessionId);
    assert.ok(detailsAfterReload?.session, 'session should survive server memory reset');
    assert.equal(detailsAfterReload.session.id, sessionId);

    const refreshedQr = issueDynamicQRToken(sessionId);
    assert.ok(refreshedQr.token, 'QR issuance must succeed after server memory reset');
    assert.equal(refreshedQr.error, undefined);

    const liveUpdate = updateClassroomSessionStatus(sessionId, 'Live');
    assert.equal(liveUpdate.error, undefined);
    assert.equal(liveUpdate.session?.status, 'Live');

    // Join using the token issued BEFORE/AFTER reload (deterministic HMAC + persisted token table)
    const joinRes = joinSessionWithQRToken({
      rawToken: firstQr.token,
      studentId: 'stu-test-1',
      studentName: 'Student One',
      rollNo: '2401000001',
    });
    assert.ok(joinRes.attempt?.id, `expected student join to succeed, got: ${joinRes.error}`);
  } finally {
    resetExamBackendForTests();
    cleanupExamTestFiles(storeName);
    delete process.env.EXAM_STORE_FILENAME;
  }
});

test('missing or deleted classroom session returns explicit not-found error', () => {
  const storeName = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeName;
  resetExamBackendForTests();

  try {
    const missing = issueDynamicQRToken('sess-does-not-exist');
    assert.equal(missing.error, 'Classroom session not found.');

    const { exam, questions } = buildSampleExamAndQuestions();
    const created = createOrStartClassroomSession({
      exam,
      questions,
      teacherName: 'Prof. Test',
      teacherEmail: 'prof_test@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    assert.ok(created.session?.id);

    const del = deleteClassroomSessionsByExamId({
      sessionId: created.session.id,
      actorEmail: 'prof_test@cgu-odisha.ac.in',
    });
    assert.equal(del.deletedCount, 1);

    const afterDelete = issueDynamicQRToken(created.session.id);
    assert.equal(afterDelete.error, 'Classroom session not found.');
  } finally {
    resetExamBackendForTests();
    cleanupExamTestFiles(storeName);
    delete process.env.EXAM_STORE_FILENAME;
  }
});

test('published results and attempt history resolve by studentId or numeric email even without rollNo, and sync updates names across attempts', () => {
  const storeName = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeName;
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = createOrStartClassroomSession({
      exam,
      questions,
      teacherName: 'Prof. Shatarupa',
      teacherEmail: 'shatarupa@cgu-odisha.ac.in',
      status: 'Live',
    });
    assert.ok(created.session?.id);
    const sessionId = created.session.id;

    const qr = issueDynamicQRToken(sessionId);
    assert.ok(qr.token);

    // Student joins using account with numeric email and initially generic/regNo name
    const joinRes = joinSessionWithQRToken({
      rawToken: qr.token,
      studentId: 'stu-2401020323',
      studentName: 'Student',
      rollNo: '2401020323',
    });
    assert.ok(joinRes.attempt?.id);

    const submitted = submitAttemptExplicitly(joinRes.attempt.id, {
      questionId: 'q-test-1',
      selectedDisplayIndices: [0],
    });
    assert.ok(submitted.attempt?.receipt);

    // Before release: history shows attempt with resultsPublished: false, published results is empty
    const preReleasePublished = listPublishedResultsForStudent({
      studentId: 'stu-2401020323',
      email: '2401020323@cgu-odisha.ac.in',
    });
    assert.equal(preReleasePublished.length, 0);

    const preReleaseHistory = listStudentAttemptHistory({
      studentId: 'stu-2401020323',
    });
    assert.equal(preReleaseHistory.length, 1);
    assert.equal(preReleaseHistory[0].resultsPublished, false);

    // Faculty releases results
    const releasedSession = toggleSessionResultsPublished(sessionId, true);
    assert.equal(releasedSession?.resultsPublished, true);

    // Student queries results with ONLY studentId (simulating account lacking registrationNumber field)
    const byStudentId = listPublishedResultsForStudent({
      studentId: 'stu-2401020323',
    });
    assert.equal(byStudentId.length, 1);
    assert.equal(byStudentId[0].obtainedMarks, 2);
    assert.equal(byStudentId[0].passed, true);

    // Student queries results with numeric email inference even if studentId differs (e.g. re-recovered local uid)
    const byEmailInference = listPublishedResultsForStudent({
      studentId: 'stu-different-uid',
      email: '2401020323@cgu-odisha.ac.in',
    });
    assert.equal(byEmailInference.length, 1);

    const postReleaseHistory = listStudentAttemptHistory({
      studentId: 'stu-2401020323',
    });
    assert.equal(postReleaseHistory.length, 1);
    assert.equal(postReleaseHistory[0].resultsPublished, true);
    assert.equal(postReleaseHistory[0].obtainedMarks, 2);

    // Profile update syncs full name and registration number into stored attempts/results/receipts
    const updatedCount = syncStudentIdentityInExamBackend({
      studentId: 'stu-2401020323',
      studentName: 'Aarav Behera',
      rollNo: '2401020323',
    });
    assert.equal(updatedCount, 1);

    const details = getClassroomSessionDetails(sessionId);
    assert.equal(details?.results?.[0]?.studentName, 'Aarav Behera');
    assert.equal(details?.results?.[0]?.rollNo, '2401020323');
    assert.equal(details?.liveStudents?.[0]?.name, 'Aarav Behera');
  } finally {
    resetExamBackendForTests();
    cleanupExamTestFiles(storeName);
    delete process.env.EXAM_STORE_FILENAME;
  }
});

test('monitor and teacher result detail avoid duplicating regNo and enrich dynamically from student account profile', async () => {
  const storeName = makeTempExamStoreName();
  const authStoreName = `test-auth-for-exam-${process.pid}-${Date.now()}.json`;
  process.env.EXAM_STORE_FILENAME = storeName;
  process.env.AUTH_STORE_FILENAME = authStoreName;
  process.env.DISABLE_FIREBASE_AUTH_SYNC = '1';
  resetExamBackendForTests();
  resetAuthStoreForTests();

  try {
    const reg = await registerStudentAccountPersistent({
      name: '2401020323',
      email: '2401020323@cgu-odisha.ac.in',
      registrationNumber: '2401020323',
      password: 'Password#123',
    });
    assert.ok(reg.user);

    const { exam, questions } = buildSampleExamAndQuestions();
    const created = createOrStartClassroomSession({
      exam,
      questions,
      teacherName: 'Prof. Shatarupa',
      teacherEmail: 'shatarupa@cgu-odisha.ac.in',
      status: 'Live',
    });
    const sessionId = created.session!.id;
    const qr = issueDynamicQRToken(sessionId);

    // Attempt recorded when studentName erroneously matched regNo
    const joined = joinSessionWithQRToken({
      rawToken: qr.token!,
      studentId: reg.user.id,
      studentName: '2401020323',
      rollNo: '2401020323',
    });
    assert.ok(joined.attempt);
    submitAttemptExplicitly(joined.attempt.id, {
      questionId: 'q-test-1',
      selectedDisplayIndices: [0],
    });
    toggleSessionResultsPublished(sessionId, true);

    // Before student updates profile: monitor and result detail must say "Student" + "2401020323", never duplicate "2401020323"
    const initialDetails = getClassroomSessionDetails(sessionId);
    assert.equal(initialDetails?.liveStudents[0].name, 'Student');
    assert.equal(initialDetails?.liveStudents[0].rollNo, '2401020323');

    const initialResultDetail = getTeacherStudentResultDetail({
      idOrStudentId: reg.user.id,
      examId: exam.id,
      sessionId,
    });
    assert.equal(initialResultDetail.studentName, 'Student');
    assert.equal(initialResultDetail.rollNo, '2401020323');

    // Once student updates their account profile name, exam endpoints dynamically show real name
    updateAuthenticatedUserProfile({
      actor: reg.user,
      name: 'Rohan Das',
      registrationNumber: '2401020323',
    });

    const enrichedDetails = getClassroomSessionDetails(sessionId);
    assert.equal(enrichedDetails?.liveStudents[0].name, 'Rohan Das');
    assert.equal(enrichedDetails?.liveStudents[0].rollNo, '2401020323');
    assert.equal(enrichedDetails?.results[0].studentName, 'Rohan Das');

    const enrichedResultDetail = getTeacherStudentResultDetail({
      idOrStudentId: reg.user.id,
      examId: exam.id,
      sessionId,
    });
    assert.equal(enrichedResultDetail.studentName, 'Rohan Das');
    assert.equal(enrichedResultDetail.result?.studentName, 'Rohan Das');
  } finally {
    resetExamBackendForTests();
    resetAuthStoreForTests();
    cleanupExamTestFiles(storeName);
    const authWorkspace = path.resolve(process.cwd(), '.pariksharthi-data', authStoreName);
    const authTmp = path.resolve(os.tmpdir(), `pariksharthi-${authStoreName}`);
    for (const p of [authWorkspace, authTmp]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.AUTH_STORE_FILENAME;
    delete process.env.DISABLE_FIREBASE_AUTH_SYNC;
  }
});

test('QR tokens strictly expire after 10s window (+2s transit) and manual refresh revokes prior QR codes immediately', () => {
  const storeName = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeName;
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = createOrStartClassroomSession({
      exam,
      questions,
      teacherName: 'Prof. Test',
      teacherEmail: 'prof_test@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    const sessionId = created.session!.id;

    const baseTime = 1_750_000_000_000;
    const qr1 = issueDynamicQRToken(sessionId, { nowMs: baseTime });
    assert.ok(qr1.token);

    // Screenshot shared to friend at home who scans 13s later -> strictly rejected (410 QR_EXPIRED)
    const lateJoin = joinSessionWithQRToken({
      rawToken: qr1.token,
      studentId: 'stu-remote-friend',
      studentName: 'Remote Friend',
      rollNo: '2401000099',
      nowMs: baseTime + 12_001,
    });
    assert.equal(lateJoin.httpStatus, 410);
    assert.equal(lateJoin.code, 'QR_EXPIRED');

    // Legitimate classroom scan at 11s -> accepted
    const validJoin = joinSessionWithQRToken({
      rawToken: qr1.token,
      studentId: 'stu-class-1',
      studentName: 'Class Student',
      rollNo: '2401000010',
      nowMs: baseTime + 11_000,
    });
    assert.ok(validJoin.attempt?.id);

    // Manual Refresh invalidates prior QR token immediately even within 12s
    const qrBeforeRefresh = issueDynamicQRToken(sessionId, { nowMs: baseTime + 20_000 });
    assert.ok(qrBeforeRefresh.token);
    const qrManualRefresh = issueDynamicQRToken(sessionId, {
      manualRefresh: true,
      nowMs: baseTime + 23_000,
    });
    assert.ok(qrManualRefresh.token);

    const revokedJoin = joinSessionWithQRToken({
      rawToken: qrBeforeRefresh.token,
      studentId: 'stu-screenshot-2',
      studentName: 'Screenshot User',
      rollNo: '2401000011',
      nowMs: baseTime + 24_000,
    });
    assert.equal(revokedJoin.httpStatus, 410);
    assert.equal(revokedJoin.code, 'QR_EXPIRED');
  } finally {
    resetExamBackendForTests();
    cleanupExamTestFiles(storeName);
    delete process.env.EXAM_STORE_FILENAME;
  }
});

test('multi-instance Upstash/Vercel KV sync prevents "Classroom session not found" and keeps waiting lobby count accurate across separate lambdas', async () => {
  const kvStore = new Map<string, string>();
  const kvSets = new Map<string, Set<string>>();
  const kvHashes = new Map<string, Map<string, string>>();
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    if (op === 'GET') {
      return kvStore.get(String(cmd[1])) ?? null;
    }
    if (op === 'SET') {
      kvStore.set(String(cmd[1]), String(cmd[2]));
      return 'OK';
    }
    if (op === 'MGET') {
      return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    }
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        if (kvStore.delete(key) || kvSets.delete(key) || kvHashes.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      const payload = cmds.map((c) => ({ result: execRedisCmd(c) }));
      return new Response(JSON.stringify(payload), { status: 200 });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  // Use a non-existent disk path per "lambda" by swapping filename & resetting memory between calls
  const storeA = makeTempExamStoreName();
  const storeB = makeTempExamStoreName();
  const storeC = makeTempExamStoreName();

  process.env.KV_REST_API_URL = 'https://mock-kv.upstash.io';
  process.env.KV_REST_API_TOKEN = 'mock-token';

  try {
    // Lambda Instance A creates the classroom session & QR
    process.env.EXAM_STORE_FILENAME = storeA;
    resetExamBackendForTests();
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Multi',
      teacherEmail: 'multi@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    assert.ok(created.session?.id);
    const sessionId = created.session.id;

    // Lambda Instance B (completely cold, different tmp store) issues a QR and lets student join
    process.env.EXAM_STORE_FILENAME = storeB;
    resetExamBackendForTests();
    const qr = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(qr.token, `Lambda B must find session in shared KV, got: ${qr.error}`);

    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr.token,
      studentId: 'stu-kv-1',
      studentName: 'Ananya Sen',
      rollNo: '2401020999',
    });
    assert.ok(joined.attempt?.id, `Student join on Lambda B failed: ${joined.error}`);
    assert.equal(joined.attempt.status, 'waiting');

    // Lambda Instance C (completely cold, different tmp store) polls session details for lobby count
    process.env.EXAM_STORE_FILENAME = storeC;
    resetExamBackendForTests();
    const details = await getClassroomSessionDetailsAsync(sessionId);
    assert.ok(details?.session, 'Lambda C must load session without 404 not found');
    assert.equal(details.session.joinedCount, 1);
    assert.equal(details.session.waitingCount, 1);
    assert.equal(details.liveStudents.length, 1);

    // Lambda A starts the exam live; cold Lambda B student poll sees 'in_progress' immediately
    process.env.EXAM_STORE_FILENAME = storeA;
    resetExamBackendForTests();
    const liveRes = await updateClassroomSessionStatusAsync(sessionId, 'Live');
    assert.equal(liveRes.session?.status, 'Live');

    process.env.EXAM_STORE_FILENAME = storeB;
    resetExamBackendForTests();
    const attemptLive = await getAttemptStateAsync(joined.attempt.id);
    assert.equal(attemptLive?.status, 'in_progress');
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeA);
    cleanupExamTestFiles(storeB);
    cleanupExamTestFiles(storeC);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});

test('Redis/Upstash storage automatically applies TTLs, purges empty closed sessions, compacts submitted attempts, and prunes expired sessions', async () => {
  const kvStore = new Map<string, string>();
  const kvTtls = new Map<string, number>();
  const kvSets = new Map<string, Set<string>>();
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    if (op === 'GET') {
      return kvStore.get(String(cmd[1])) ?? null;
    }
    if (op === 'SET') {
      const key = String(cmd[1]);
      kvStore.set(key, String(cmd[2]));
      if (String(cmd[3] ?? '').toUpperCase() === 'EX' && typeof cmd[4] === 'number') {
        kvTtls.set(key, cmd[4]);
      }
      return 'OK';
    }
    if (op === 'EXPIRE') {
      kvTtls.set(String(cmd[1]), Number(cmd[2]));
      return 1;
    }
    if (op === 'MGET') {
      return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    }
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        kvTtls.delete(key);
        if (kvStore.delete(key) || kvSets.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      return new Response(JSON.stringify(cmds.map((c) => ({ result: execRedisCmd(c) }))), {
        status: 200,
      });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-kv.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
  process.env.KV_CLOSED_SESSION_TTL_SECONDS = '3600';
  resetExamBackendForTests();

  try {
    // 1. Empty test session closed -> purged immediately from Redis
    const emptyExam = buildSampleExamAndQuestions();
    emptyExam.exam.id = 'exam-empty-test';
    const emptySess = await createOrStartClassroomSessionAsync({
      exam: emptyExam.exam,
      questions: emptyExam.questions,
      teacherName: 'Prof. Cleanup',
      teacherEmail: 'cleanup@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    assert.ok(emptySess.session?.id);
    assert.equal(kvTtls.get(`prk:v1:exam:session:${emptySess.session.id}`), 86400);
    await stopClassroomSessionEarlyAsync(emptySess.session.id);
    assert.equal(kvStore.has(`prk:v1:exam:session:${emptySess.session.id}`), false);
    assert.equal(kvStore.has('prk:v1:exam:active:exam-empty-test'), false);
    assert.equal(kvSets.get('prk:v1:exam:sessions-index')?.has(emptySess.session.id) ?? false, false);

    // 2. Real exam session with student -> compacted on submit/close, active key deleted, 3600s TTL set, reviews preserved
    const usedExam = buildSampleExamAndQuestions();
    usedExam.exam.id = 'exam-used-1';
    const usedSess = await createOrStartClassroomSessionAsync({
      exam: usedExam.exam,
      questions: usedExam.questions,
      teacherName: 'Prof. Cleanup',
      teacherEmail: 'cleanup@cgu-odisha.ac.in',
      status: 'Live',
    });
    const usedSessionId = usedSess.session!.id;
    const qr = await issueDynamicQRTokenAsync(usedSessionId);
    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr.token!,
      studentId: 'stu-ttl-1',
      studentName: 'Meera Das',
      rollNo: '2401099999',
    });
    assert.ok(joined.attempt?.id);

    await submitAttemptExplicitlyAsync(joined.attempt.id, {
      questionId: 'q-test-1',
      selectedDisplayIndices: [0],
    });
    await stopClassroomSessionEarlyAsync(usedSessionId);
    await toggleSessionResultsPublishedAsync(usedSessionId, true);

    assert.equal(kvStore.has('prk:v1:exam:active:exam-used-1'), false);
    assert.equal(kvTtls.get(`prk:v1:exam:session:${usedSessionId}`), 3600);
    assert.equal(kvTtls.get(`prk:v1:exam:attempt:${joined.attempt.id}`), 3600);

    const compactedAttempt = JSON.parse(
      kvStore.get(`prk:v1:exam:attempt:${joined.attempt.id}`)!
    ) as { orderedQuestions: unknown[] };
    assert.equal(compactedAttempt.orderedQuestions.length, 0);

    // Cold server instance reading compacted Redis records still sees full question reviews
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const published = await listPublishedResultsForStudentAsync({ studentId: 'stu-ttl-1' });
    assert.equal(published.length, 1);
    assert.equal(published[0].reviews.length, 1);
    assert.equal(published[0].reviews[0].isCorrect, true);

    // 3. Expired session IDs in index are pruned automatically on a fresh cold read
    kvSets.get('prk:v1:exam:sessions-index')?.add('sess-already-expired-in-redis');
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    await listClassroomSessionsAsync({ includeAll: true });
    assert.equal(
      kvSets.get('prk:v1:exam:sessions-index')?.has('sess-already-expired-in-redis') ?? false,
      false
    );

    // 4. Manual cleanup wipes remaining closed sessions immediately across disk + Redis
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const cleaned = await cleanupClosedClassroomSessionsAsync({
      actorEmail: 'cleanup@cgu-odisha.ac.in',
    });
    assert.equal(cleaned.clearedSessions, 1);
    assert.equal(cleaned.clearedAttempts, 1);
    assert.equal(kvStore.has(`prk:v1:exam:session:${usedSessionId}`), false);
    assert.equal(kvStore.has(`prk:v1:exam:attempt:${joined.attempt.id}`), false);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_CLOSED_SESSION_TTL_SECONDS;
  }
});

test('Redis command amplification stays minimal for QR rotation and attempt state polling', async () => {
  const kvStore = new Map<string, string>();
  const kvSets = new Map<string, Set<string>>();
  const cmdLog: string[] = [];
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    cmdLog.push(op);
    if (op === 'GET') {
      return kvStore.get(String(cmd[1])) ?? null;
    }
    if (op === 'SET') {
      kvStore.set(String(cmd[1]), String(cmd[2]));
      return 'OK';
    }
    if (op === 'EXPIRE') {
      return 1;
    }
    if (op === 'MGET') {
      return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    }
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        if (kvStore.delete(key) || kvSets.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      return new Response(JSON.stringify(cmds.map((c) => ({ result: execRedisCmd(c) }))), {
        status: 200,
      });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-kv.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Opt',
      teacherEmail: 'opt@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    const sessionId = created.session!.id;
    const qrInit = await issueDynamicQRTokenAsync(sessionId);
    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qrInit.token!,
      studentId: 'stu-opt-1',
      studentName: 'Kabir Rao',
      rollNo: '2401000123',
    });
    assert.ok(joined.attempt?.id);
    const attemptId = joined.attempt.id;

    // 1. Cold QR rotation: hydrates live attempts so joined/waiting counts update on every QR refresh with zero SET writes
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    cmdLog.length = 0;

    const ownerMeta = await getSessionOwnerMetaAsync(sessionId);
    assert.equal(ownerMeta?.teacherEmail, 'opt@cgu-odisha.ac.in');
    const rotated = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(rotated.token);
    assert.equal(
      rotated.session?.joinedCount,
      1,
      'cold auto-rotate must return fresh authoritative Joined count on every QR refresh'
    );
    assert.equal(rotated.session?.waitingCount, 1);
    assert.equal(cmdLog.filter((op) => op === 'SET').length, 0);

    // Repeat ownership check within cache TTL hits memory cache
    cmdLog.length = 0;
    await getSessionOwnerMetaAsync(sessionId);
    assert.equal(cmdLog.length, 0);

    // Manual refresh also hydrates attempts and returns accurate joined/waiting lobby counts
    const manualQr = await issueDynamicQRTokenAsync(sessionId, { manualRefresh: true });
    assert.ok(manualQr.token);
    assert.equal(manualQr.session?.joinedCount, 1);
    assert.equal(manualQr.session?.waitingCount, 1);

    // 2. Cold attempt read must NOT write back to Redis, and repeat read within 3s uses cache
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    cmdLog.length = 0;

    const attemptCold = await getAttemptStateAsync(attemptId);
    assert.ok(attemptCold);
    assert.equal(attemptCold.status, 'waiting');
    assert.equal(cmdLog.filter((op) => op === 'SET').length, 0);

    cmdLog.length = 0;
    await getAttemptStateAsync(attemptId);
    assert.equal(cmdLog.length, 0);

    // Waiting-state poll past 1s TTL checks only the session key (1 GET, no attempt fetch while still waiting)
    const origNow = Date.now;
    try {
      Date.now = () => origNow() + 1_200;
      cmdLog.length = 0;
      const stillWaiting = await getAttemptStateAsync(attemptId);
      assert.equal(stillWaiting?.status, 'waiting');
      assert.equal(cmdLog.filter((op) => op === 'GET').length, 1);
      assert.equal(cmdLog.filter((op) => op === 'SET').length, 0);
    } finally {
      Date.now = origNow;
    }

    // 3. Submitted attempt read from a cold instance must NOT trigger repeated SET writes
    await updateClassroomSessionStatusAsync(sessionId, 'Live');
    const unlockedWait = await getAttemptStateAsync(attemptId);
    assert.equal(unlockedWait?.status, 'in_progress');
    const submittedRes = await submitAttemptExplicitlyAsync(attemptId, {
      questionId: 'q-test-1',
      selectedDisplayIndices: [0],
    });
    assert.equal(submittedRes.attempt?.status, 'submitted');
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    cmdLog.length = 0;

    const submittedRead1 = await getAttemptStateAsync(attemptId);
    assert.equal(submittedRead1?.status, 'submitted');
    assert.equal(cmdLog.filter((op) => op === 'SET').length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('leaving waiting lobby decrements Joined count across Lambdas, blocks leaving once Live, and deleting a live exam purges warm ghost sessions', async () => {
  const kvStore = new Map<string, string>();
  const kvSets = new Map<string, Set<string>>();
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    if (op === 'GET') {
      return kvStore.get(String(cmd[1])) ?? null;
    }
    if (op === 'SET') {
      kvStore.set(String(cmd[1]), String(cmd[2]));
      return 'OK';
    }
    if (op === 'EXPIRE') {
      return 1;
    }
    if (op === 'MGET') {
      return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    }
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        if (kvStore.delete(key) || kvSets.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      return new Response(JSON.stringify(cmds.map((c) => ({ result: execRedisCmd(c) }))), {
        status: 200,
      });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-kv.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Lobby',
      teacherEmail: 'lobby@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    const sessionId = created.session!.id;
    const qr1 = await issueDynamicQRTokenAsync(sessionId);

    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr1.token!,
      studentId: 'stu-leave-1',
      studentName: 'Sanya Roy',
      rollNo: '2401088888',
    });
    assert.ok(joined.attempt?.id);

    const beforeLeave = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(beforeLeave?.session.joinedCount, 1);
    assert.equal(beforeLeave?.session.waitingCount, 1);

    // Student leaves waiting lobby
    const left = await leaveWaitingAttemptAsync(joined.attempt.id);
    assert.equal(left.ok, true);
    assert.equal(left.joinedCount, 0);
    assert.equal(left.waitingCount, 0);

    // Separate cold instance confirms Joined count is 0 and attempt is gone
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const afterLeave = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(afterLeave?.session.joinedCount, 0);
    assert.equal(afterLeave?.session.waitingCount, 0);

    // Rejoin while still waiting, then faculty starts Live -> leaving is blocked (409)
    const qr2 = await issueDynamicQRTokenAsync(sessionId);
    const rejoined = await joinSessionWithQRTokenAsync({
      rawToken: qr2.token!,
      studentId: 'stu-leave-1',
      studentName: 'Sanya Roy',
      rollNo: '2401088888',
    });
    assert.ok(rejoined.attempt?.id);
    await updateClassroomSessionStatusAsync(sessionId, 'Live');

    const blockedLeave = await leaveWaitingAttemptAsync(rejoined.attempt.id);
    assert.equal(blockedLeave.httpStatus, 409);

    // Warm instance has the live session loaded
    const warmBeforeDelete = await listClassroomSessionsAsync({ includeAll: true, force: true });
    assert.equal(warmBeforeDelete.length, 1);

    // Delete session directly in Redis (simulating deletion on another Lambda)
    kvStore.delete(`prk:v1:exam:session:${sessionId}`);
    kvStore.delete(`prk:v1:exam:attempt:${rejoined.attempt.id}`);
    kvStore.delete(`prk:v1:exam:active:${exam.id}`);
    kvSets.delete('prk:v1:exam:sessions-index');
    kvSets.delete(`prk:v1:exam:session-attempts:${sessionId}`);

    // Warm instance forcing fresh list MUST purge the ghost session immediately (no stuck "1 live")
    const afterDeleteList = await listClassroomSessionsAsync({ includeAll: true, force: true });
    assert.equal(afterDeleteList.length, 0);

    // Deleting via deleteClassroomSessionsByExamIdAsync cleans up cleanly too
    const created2 = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Lobby',
      teacherEmail: 'lobby@cgu-odisha.ac.in',
      status: 'Live',
    });
    assert.ok(created2.session?.id);
    const delRes = await deleteClassroomSessionsByExamIdAsync({
      examId: exam.id,
      sessionId: created2.session.id,
      actorEmail: 'lobby@cgu-odisha.ac.in',
    });
    assert.equal(delRes.deletedCount, 1);
    assert.equal((await listClassroomSessionsAsync({ includeAll: true, force: true })).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('deduplicates concurrent double-joins, prunes orphan attempt IDs, and collapses duplicate active sessions per exam', async () => {
  const kvStore = new Map<string, string>();
  const kvSets = new Map<string, Set<string>>();
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    if (op === 'GET') return kvStore.get(String(cmd[1])) ?? null;
    if (op === 'SET') {
      kvStore.set(String(cmd[1]), String(cmd[2]));
      return 'OK';
    }
    if (op === 'EXPIRE') return 1;
    if (op === 'MGET') return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        if (kvStore.delete(key) || kvSets.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      return new Response(JSON.stringify(cmds.map((c) => ({ result: execRedisCmd(c) }))), {
        status: 200,
      });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-kv.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Dedup',
      teacherEmail: 'dedup@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    const sessionId = created.session!.id;
    const qr = await issueDynamicQRTokenAsync(sessionId);
    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr.token!,
      studentId: 'stu-dup-1',
      studentName: 'Aarav Sen',
      rollNo: '2401099999',
    });
    assert.ok(joined.attempt?.id);

    // 1. Inject a duplicate attempt record from a race condition + an orphan deleted attempt ID
    const realAttKey = `prk:v1:exam:attempt:${joined.attempt.id}`;
    const realAtt = JSON.parse(kvStore.get(realAttKey)!);
    const raceAttId = `att-${sessionId}-racecopy`;
    kvStore.set(
      `prk:v1:exam:attempt:${raceAttId}`,
      JSON.stringify({ ...realAtt, id: raceAttId, startedAt: realAtt.startedAt + 500 })
    );
    const orphanAttId = `att-${sessionId}-orphan`;
    const attSet = kvSets.get(`prk:v1:exam:session-attempts:${sessionId}`)!;
    attSet.add(raceAttId);
    attSet.add(orphanAttId);

    const rawSessKey = `prk:v1:exam:session:${sessionId}`;
    const rawSess = JSON.parse(kvStore.get(rawSessKey)!);
    rawSess.attemptIds = [joined.attempt.id, raceAttId, orphanAttId];
    kvStore.set(rawSessKey, JSON.stringify(rawSess));

    // Cold Lambda must report exactly 1 student (not 2 or 3!)
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const details = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(details?.session.joinedCount, 1);
    assert.equal(details?.session.waitingCount, 1);
    assert.equal(details?.liveStudents.length, 1);

    // 2. Simulate leaving lobby on another Lambda -> warm Lambda meta-only sync must NOT resurrect deleted ID
    const emptySess = { ...rawSess, attemptIds: [] };
    kvStore.set(rawSessKey, JSON.stringify(emptySess));
    kvStore.delete(realAttKey);
    kvStore.delete(`prk:v1:exam:attempt:${raceAttId}`);
    attSet.clear();

    const listAfterClear = await listClassroomSessionsAsync({ includeAll: true, force: true });
    assert.equal(listAfterClear.length, 1);
    assert.equal(listAfterClear[0].joinedCount, 0);
    assert.equal(listAfterClear[0].waitingCount, 0);

    // 3. Inject a second duplicate active session for the SAME exam.id (empty) alongside one with 1 student
    const qr2 = await issueDynamicQRTokenAsync(sessionId);
    await joinSessionWithQRTokenAsync({
      rawToken: qr2.token!,
      studentId: 'stu-dup-1',
      studentName: 'Aarav Sen',
      rollNo: '2401099999',
    });
    const dupSessId = `${sessionId}-dup`;
    const currSess = JSON.parse(kvStore.get(rawSessKey)!);
    kvStore.set(
      `prk:v1:exam:session:${dupSessId}`,
      JSON.stringify({
        ...currSess,
        id: dupSessId,
        createdAt: currSess.createdAt + 5000,
        attemptIds: [],
      })
    );
    kvSets.get('prk:v1:exam:sessions-index')!.add(dupSessId);

    const dedupedList = await listClassroomSessionsAsync({
      teacherEmail: 'dedup@cgu-odisha.ac.in',
      force: true,
    });
    assert.equal(dedupedList.length, 1, 'duplicate active sessions for the same exam must collapse to 1');
    assert.equal(dedupedList[0].id, sessionId, 'must prefer the session that has the waiting student');
    assert.equal(dedupedList[0].joinedCount, 1);
    assert.equal(dedupedList[0].waitingCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('auto QR refresh always returns fresh lobby counts, prevents false disconnects, and stop preserves graded results while closing session', async () => {
  const kvStore = new Map<string, string>();
  const kvSets = new Map<string, Set<string>>();
  const originalFetch = globalThis.fetch;

  const execRedisCmd = (cmd: unknown[]) => {
    const op = String(cmd[0] ?? '').toUpperCase();
    if (op === 'GET') return kvStore.get(String(cmd[1])) ?? null;
    if (op === 'SET') {
      kvStore.set(String(cmd[1]), String(cmd[2]));
      return 'OK';
    }
    if (op === 'EXPIRE') return 1;
    if (op === 'MGET') return cmd.slice(1).map((k) => kvStore.get(String(k)) ?? null);
    if (op === 'DEL') {
      let n = 0;
      for (const k of cmd.slice(1)) {
        const key = String(k);
        if (kvStore.delete(key) || kvSets.delete(key)) n++;
      }
      return n;
    }
    if (op === 'SADD') {
      const key = String(cmd[1]);
      let set = kvSets.get(key);
      if (!set) {
        set = new Set<string>();
        kvSets.set(key, set);
      }
      let added = 0;
      for (const m of cmd.slice(2)) {
        const val = String(m);
        if (!set.has(val)) {
          set.add(val);
          added++;
        }
      }
      return added;
    }
    if (op === 'SREM') {
      const set = kvSets.get(String(cmd[1]));
      if (!set) return 0;
      let removed = 0;
      for (const m of cmd.slice(2)) {
        if (set.delete(String(m))) removed++;
      }
      return removed;
    }
    if (op === 'SMEMBERS') {
      const set = kvSets.get(String(cmd[1]));
      return set ? Array.from(set) : [];
    }
    return null;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://mock-kv.upstash.io/pipeline') {
      const cmds = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
      return new Response(JSON.stringify(cmds.map((c) => ({ result: execRedisCmd(c) }))), {
        status: 200,
      });
    }
    if (url === 'https://mock-kv.upstash.io') {
      const cmd = JSON.parse(String(init?.body ?? '[]')) as unknown[];
      return new Response(JSON.stringify({ result: execRedisCmd(cmd) }), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-kv.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';
  resetExamBackendForTests();

  try {
    const { exam, questions } = buildSampleExamAndQuestions();
    const created = await createOrStartClassroomSessionAsync({
      exam,
      questions,
      teacherName: 'Prof. Sync',
      teacherEmail: 'sync@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    const sessionId = created.session!.id;
    const qr1 = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(qr1.session, 'auto QR refresh must return session snapshot');
    assert.equal(qr1.session.joinedCount, 0);

    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr1.token!,
      studentId: 'stu-sync-1',
      studentName: 'Meera Das',
      rollNo: '2401055555',
    });
    assert.ok(joined.attempt?.id);

    // Simulate a separate cold Lambda instance rotating the QR automatically (NOT manualRefresh)
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();

    const qrAutoAfterJoin = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(qrAutoAfterJoin.session, 'auto QR refresh on cold Lambda must return fresh session');
    assert.equal(qrAutoAfterJoin.session.joinedCount, 1);
    assert.equal(qrAutoAfterJoin.session.waitingCount, 1);
    assert.equal(qrAutoAfterJoin.session.disconnectedCount, 0);

    // Even if waiting student heartbeat is 4 minutes old, lobby count stays Waiting (0 Disconnected)
    const attKey = `prk:v1:exam:attempt:${joined.attempt.id}`;
    const storedAtt = JSON.parse(kvStore.get(attKey)!);
    storedAtt.lastSeenAt = Date.now() - 240_000;
    kvStore.set(attKey, JSON.stringify(storedAtt));
    resetExamBackendForTests();

    const lobbyDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(lobbyDetails?.session.waitingCount, 1);
    assert.equal(lobbyDetails?.session.disconnectedCount, 0);

    // Start Live — refreshes lastSeenAt so student starts In Progress, never Disconnected
    const live = await updateClassroomSessionStatusAsync(sessionId, 'Live');
    assert.equal(live.session?.status, 'Live');
    assert.equal(live.session?.inProgressCount, 1);
    assert.equal(live.session?.disconnectedCount, 0);

    // Simulate 65s gap between heartbeats — active student must still be In Progress (not flipping to Disconnected)
    const liveAtt = JSON.parse(kvStore.get(attKey)!);
    liveAtt.lastSeenAt = Date.now() - 65_000;
    kvStore.set(attKey, JSON.stringify(liveAtt));
    resetExamBackendForTests();

    const midLiveDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(midLiveDetails?.session.inProgressCount, 1);
    assert.equal(midLiveDetails?.session.disconnectedCount, 0);

    // Stop session early — immediately Closed, active key removed, graded results preserved
    const stopped = await stopClassroomSessionEarlyAsync(sessionId);
    assert.equal(stopped.session?.status, 'Closed');
    assert.equal(kvStore.get(`prk:v1:exam:active:${exam.id}`), undefined);

    const postStopDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(postStopDetails?.session.status, 'Closed');
    assert.equal(postStopDetails?.results.length, 1);

    // Re-calling createOrStartClassroomSessionAsync on a live session never downgrades it back to Waiting
    const reopened = await createOrStartClassroomSessionAsync({
      exam: { ...exam, id: 'exam-live-guard' },
      questions,
      teacherName: 'Prof. Sync',
      teacherEmail: 'sync@cgu-odisha.ac.in',
      status: 'Live',
    });
    assert.equal(reopened.session?.status, 'Live');
    const rechecked = await createOrStartClassroomSessionAsync({
      exam: { ...exam, id: 'exam-live-guard' },
      questions,
      preferredSessionId: reopened.session!.id,
      teacherName: 'Prof. Sync',
      teacherEmail: 'sync@cgu-odisha.ac.in',
      status: 'Waiting for Students',
    });
    assert.equal(rechecked.session?.status, 'Live', 'existing Live session must never reset to Waiting');
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});


