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
  listDeletedExamIdsAsync,
  listPublishedResultsForStudent,
  listPublishedResultsForStudentAsync,
  listStudentAttemptHistory,
  markAttemptEnteredFullscreenAsync,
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

function createMockFirestoreRest() {
  const baseUrl =
    'https://firestore.googleapis.com/v1/projects/test-proj/databases/(default)/documents';
  // Map: collection -> docId -> Firestore REST fields object
  const db = new Map<string, Map<string, Record<string, unknown>>>();
  const opLog: Array<{ method: string; path: string }> = [];

  const getCol = (col: string) => {
    let m = db.get(col);
    if (!m) {
      m = new Map<string, Record<string, unknown>>();
      db.set(col, m);
    }
    return m;
  };

  const docName = (col: string, id: string) =>
    `projects/test-proj/databases/(default)/documents/${col}/${id}`;

  const parseDocPath = (fullPath: string): { col: string; id: string } | null => {
    const marker = '/documents/';
    const idx = fullPath.indexOf(marker);
    if (idx < 0) return null;
    const rel = fullPath.slice(idx + marker.length);
    const parts = rel.split('/');
    if (parts.length !== 2) return null;
    return { col: decodeURIComponent(parts[0]), id: decodeURIComponent(parts[1]) };
  };

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  const fetchMock: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (!urlStr.startsWith(baseUrl)) {
      throw new Error(`Unexpected fetch URL in Firestore mock: ${urlStr}`);
    }
    const method = (init?.method ?? 'GET').toUpperCase();
    const rest = urlStr.slice(baseUrl.length);
    opLog.push({ method, path: rest });

    if (rest === ':batchGet' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { documents?: string[] };
      const results = (body.documents ?? []).map((p) => {
        const parsed = parseDocPath(p);
        if (!parsed) return { missing: p };
        const fields = getCol(parsed.col).get(parsed.id);
        if (!fields) return { missing: p };
        return { found: { name: docName(parsed.col, parsed.id), fields: clone(fields) } };
      });
      return new Response(JSON.stringify(results), { status: 200 });
    }

    if (rest === ':commit' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        writes?: Array<{
          update?: { name: string; fields?: Record<string, unknown> };
          delete?: string;
        }>;
      };
      for (const w of body.writes ?? []) {
        if (w.delete) {
          const parsed = parseDocPath(w.delete);
          if (parsed) getCol(parsed.col).delete(parsed.id);
        } else if (w.update?.name) {
          const parsed = parseDocPath(w.update.name);
          if (parsed) getCol(parsed.col).set(parsed.id, clone(w.update.fields ?? {}));
        }
      }
      return new Response(JSON.stringify({ writeResults: [] }), { status: 200 });
    }

    const qIdx = rest.indexOf('?');
    const pathOnly = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
    const segments = pathOnly.replace(/^\/+/, '').split('/').filter(Boolean);

    // List collection
    if (segments.length === 1 && method === 'GET') {
      const col = decodeURIComponent(segments[0]);
      const docs = Array.from(getCol(col).entries()).map(([id, fields]) => ({
        name: docName(col, id),
        fields: clone(fields),
      }));
      return new Response(JSON.stringify({ documents: docs }), { status: 200 });
    }

    // Single document CRUD
    if (segments.length === 2) {
      const col = decodeURIComponent(segments[0]);
      const id = decodeURIComponent(segments[1]);
      const colMap = getCol(col);
      if (method === 'GET') {
        const fields = colMap.get(id);
        if (!fields) return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
        return new Response(JSON.stringify({ name: docName(col, id), fields: clone(fields) }), { status: 200 });
      }
      if (method === 'PATCH' || method === 'PUT') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { fields?: Record<string, unknown> };
        const fields = clone(body.fields ?? {});
        colMap.set(id, fields);
        return new Response(JSON.stringify({ name: docName(col, id), fields: clone(fields) }), { status: 200 });
      }
      if (method === 'DELETE') {
        colMap.delete(id);
        return new Response(JSON.stringify({}), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ error: 'Unhandled mock route' }), { status: 400 });
  };

  return { baseUrl, db, opLog, getCol, fetchMock };
}

test('unified Firebase Firestore sync keeps classroom sessions, QR joins, and lobby counts accurate across separate lambdas', async () => {
  const fsMock = createMockFirestoreRest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fsMock.fetchMock;

  const storeA = makeTempExamStoreName();
  const storeB = makeTempExamStoreName();
  const storeC = makeTempExamStoreName();

  process.env.FIRESTORE_REST_URL = fsMock.baseUrl;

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

    // Lambda Instance B (completely cold) issues a QR and lets student join
    process.env.EXAM_STORE_FILENAME = storeB;
    resetExamBackendForTests();
    const qr = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(qr.token, `Lambda B must find session in Firestore, got: ${qr.error}`);

    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr.token,
      studentId: 'stu-fs-1',
      studentName: 'Ananya Sen',
      rollNo: '2401020999',
    });
    assert.ok(joined.attempt?.id, `Student join on Lambda B failed: ${joined.error}`);
    assert.equal(joined.attempt.status, 'waiting');

    // Lambda Instance C (completely cold) polls session details for lobby count
    process.env.EXAM_STORE_FILENAME = storeC;
    resetExamBackendForTests();
    const details = await getClassroomSessionDetailsAsync(sessionId);
    assert.ok(details?.session, 'Lambda C must load session without 404 not found');
    assert.equal(details.session.joinedCount, 0);
    assert.equal(details.session.waitingCount, 1);
    assert.equal(details.liveStudents.length, 1);

    // Lambda A starts the exam live; cold Lambda B student poll sees 'in_progress' immediately
    process.env.EXAM_STORE_FILENAME = storeA;
    resetExamBackendForTests();
    const liveRes = await updateClassroomSessionStatusAsync(sessionId, 'Live');
    assert.equal(liveRes.session?.status, 'Live');
    // Before student enters fullscreen exam mode, they stay in Waiting (not Joined yet)
    assert.equal(liveRes.session?.waitingCount, 1);
    assert.equal(liveRes.session?.joinedCount, 0);

    process.env.EXAM_STORE_FILENAME = storeB;
    resetExamBackendForTests();
    const attemptLive = await getAttemptStateAsync(joined.attempt.id);
    assert.equal(attemptLive?.status, 'in_progress');

    // Once student enters fullscreen exam mode, Waiting drops to 0 and Joined increases to 1
    const entered = await markAttemptEnteredFullscreenAsync(joined.attempt.id);
    assert.equal(entered.waitingCount, 0);
    assert.equal(entered.joinedCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeA);
    cleanupExamTestFiles(storeB);
    cleanupExamTestFiles(storeC);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.FIRESTORE_REST_URL;
  }
});

test('Firestore keeps closed 0-attempt sessions Closed (never stuck Live), closes duplicate active sessions, and persists deletedExam tombstones', async () => {
  const fsMock = createMockFirestoreRest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fsMock.fetchMock;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.FIRESTORE_REST_URL = fsMock.baseUrl;
  resetExamBackendForTests();

  try {
    // 1. Stopping an exam with 0 attempts AND a duplicate active session closes BOTH cleanly
    const emptyExam = buildSampleExamAndQuestions();
    emptyExam.exam.id = 'quiz-04';
    emptyExam.exam.title = 'quiz-04';
    const s1 = await createOrStartClassroomSessionAsync({
      exam: emptyExam.exam,
      questions: emptyExam.questions,
      teacherName: 'Prof. Panda',
      teacherEmail: 'panda@cgu-odisha.ac.in',
      status: 'Live',
    });
    assert.ok(s1.session?.id);

    // Inject a duplicate active session in Firestore for the SAME exam.id
    const s1Doc = JSON.parse(
      JSON.stringify(fsMock.getCol('classroomSessions').get(s1.session.id)!)
    ) as Record<string, { stringValue?: string; integerValue?: string }>;
    const dupId = `${s1.session.id}-dup`;
    s1Doc.id = { stringValue: dupId };
    s1Doc.status = { stringValue: 'Live' };
    s1Doc.createdAt = { integerValue: String(Date.now() + 2000) };
    fsMock.getCol('classroomSessions').set(dupId, s1Doc);

    const stopped = await stopClassroomSessionEarlyAsync(s1.session.id);
    assert.equal(stopped.session?.status, 'Closed');

    // Cold instance reads Firestore: zero active sessions remain, closed quiz-04 appears as Closed
    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const afterStop = await listClassroomSessionsAsync({
      teacherEmail: 'panda@cgu-odisha.ac.in',
      force: true,
    });
    const activeAfterStop = afterStop.filter((s) => s.status !== 'Closed');
    assert.equal(activeAfterStop.length, 0, 'no duplicate session may stay Live after stop');
    assert.ok(afterStop.some((s) => s.examId === 'quiz-04' && s.status === 'Closed'));

    // 2. Deleting an exam writes a deletedExams tombstone and hides it from all instances
    const delRes = await deleteClassroomSessionsByExamIdAsync({
      examId: 'quiz-04',
      actorEmail: 'panda@cgu-odisha.ac.in',
    });
    assert.ok(delRes.deletedCount >= 1);
    assert.equal(fsMock.getCol('deletedExams').has('quiz-04'), true);

    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const deletedIds = await listDeletedExamIdsAsync({ force: true });
    assert.ok(deletedIds.includes('quiz-04'));
    const afterDelete = await listClassroomSessionsAsync({ includeAll: true, force: true });
    assert.equal(afterDelete.some((s) => s.examId === 'quiz-04'), false);

    // 3. Re-calling delete + cleanup preserves graded student review results before manual cleanup
    const usedExam = buildSampleExamAndQuestions();
    usedExam.exam.id = 'exam-used-1';
    const usedSess = await createOrStartClassroomSessionAsync({
      exam: usedExam.exam,
      questions: usedExam.questions,
      teacherName: 'Prof. Panda',
      teacherEmail: 'panda@cgu-odisha.ac.in',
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
    await submitAttemptExplicitlyAsync(joined.attempt!.id, {
      questionId: 'q-test-1',
      selectedDisplayIndices: [0],
    });
    await stopClassroomSessionEarlyAsync(usedSessionId);
    await toggleSessionResultsPublishedAsync(usedSessionId, true);

    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const published = await listPublishedResultsForStudentAsync({ studentId: 'stu-ttl-1' });
    assert.equal(published.length, 1);
    assert.equal(published[0].reviews.length, 1);
    assert.equal(published[0].reviews[0].isCorrect, true);

    const cleaned = await cleanupClosedClassroomSessionsAsync({
      actorEmail: 'panda@cgu-odisha.ac.in',
    });
    assert.equal(cleaned.clearedSessions, 1);
    assert.equal(cleaned.clearedAttempts, 1);
    assert.equal(fsMock.getCol('classroomSessions').has(usedSessionId), false);
    assert.equal(fsMock.getCol('sessionAttempts').has(joined.attempt!.id), false);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.FIRESTORE_REST_URL;
  }
});

test('Firestore write amplification stays minimal for QR rotation and attempt state polling', async () => {
  const fsMock = createMockFirestoreRest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fsMock.fetchMock;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.FIRESTORE_REST_URL = fsMock.baseUrl;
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

    // 1. Cold QR rotation returns fresh lobby counts with zero Firestore writes
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    fsMock.opLog.length = 0;

    const ownerMeta = await getSessionOwnerMetaAsync(sessionId);
    assert.equal(ownerMeta?.teacherEmail, 'opt@cgu-odisha.ac.in');
    const rotated = await issueDynamicQRTokenAsync(sessionId);
    assert.ok(rotated.token);
    assert.equal(rotated.session?.joinedCount, 0);
    assert.equal(rotated.session?.waitingCount, 1);
    assert.equal(
      fsMock.opLog.filter((o) => o.method === 'PATCH' || o.path === ':commit').length,
      0
    );

    // Repeat ownership check within cache TTL hits memory cache
    fsMock.opLog.length = 0;
    await getSessionOwnerMetaAsync(sessionId);
    assert.equal(fsMock.opLog.length, 0);

    // 2. Cold attempt read must NOT write back, and repeat read within TTL uses cache
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    fsMock.opLog.length = 0;

    const attemptCold = await getAttemptStateAsync(attemptId);
    assert.equal(attemptCold?.status, 'waiting');
    assert.equal(
      fsMock.opLog.filter((o) => o.method === 'PATCH' || o.path === ':commit').length,
      0
    );

    fsMock.opLog.length = 0;
    await getAttemptStateAsync(attemptId);
    assert.equal(fsMock.opLog.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.FIRESTORE_REST_URL;
  }
});

test('leaving waiting lobby decrements Joined count across Lambdas, blocks leaving once Live, and deleting a live exam purges ghost sessions', async () => {
  const fsMock = createMockFirestoreRest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fsMock.fetchMock;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.FIRESTORE_REST_URL = fsMock.baseUrl;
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
    assert.equal(beforeLeave?.session.joinedCount, 0);
    assert.equal(beforeLeave?.session.waitingCount, 1);

    const left = await leaveWaitingAttemptAsync(joined.attempt.id);
    assert.equal(left.ok, true);
    assert.equal(left.joinedCount, 0);
    assert.equal(left.waitingCount, 0);

    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();
    const afterLeave = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(afterLeave?.session.joinedCount, 0);
    assert.equal(afterLeave?.session.waitingCount, 0);

    const qr2 = await issueDynamicQRTokenAsync(sessionId);
    const rejoined = await joinSessionWithQRTokenAsync({
      rawToken: qr2.token!,
      studentId: 'stu-leave-1',
      studentName: 'Sanya Roy',
      rollNo: '2401088888',
    });
    await updateClassroomSessionStatusAsync(sessionId, 'Live');

    const blockedLeave = await leaveWaitingAttemptAsync(rejoined.attempt!.id);
    assert.equal(blockedLeave.httpStatus, 409);

    const delRes = await deleteClassroomSessionsByExamIdAsync({
      examId: exam.id,
      sessionId,
      actorEmail: 'lobby@cgu-odisha.ac.in',
    });
    assert.equal(delRes.deletedCount, 1);
    assert.equal((await listClassroomSessionsAsync({ includeAll: true, force: true })).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.FIRESTORE_REST_URL;
  }
});

test('auto QR refresh returns fresh lobby counts, prevents false disconnects, and prevents Live -> Waiting regression', async () => {
  const fsMock = createMockFirestoreRest();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fsMock.fetchMock;

  const storeFile = makeTempExamStoreName();
  process.env.EXAM_STORE_FILENAME = storeFile;
  process.env.FIRESTORE_REST_URL = fsMock.baseUrl;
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
    assert.equal(qr1.session?.joinedCount, 0);

    const joined = await joinSessionWithQRTokenAsync({
      rawToken: qr1.token!,
      studentId: 'stu-sync-1',
      studentName: 'Meera Das',
      rollNo: '2401055555',
    });
    assert.ok(joined.attempt?.id);

    cleanupExamTestFiles(storeFile);
    resetExamBackendForTests();

    const qrAutoAfterJoin = await issueDynamicQRTokenAsync(sessionId);
    assert.equal(qrAutoAfterJoin.session?.joinedCount, 0);
    assert.equal(qrAutoAfterJoin.session?.waitingCount, 1);
    assert.equal(qrAutoAfterJoin.session?.disconnectedCount, 0);

    // Waiting student stays Waiting even after 4 minutes without heartbeat
    const attFields = fsMock.getCol('sessionAttempts').get(joined.attempt.id)!;
    attFields.lastSeenAt = { integerValue: String(Date.now() - 240_000) };
    resetExamBackendForTests();

    const lobbyDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(lobbyDetails?.session.waitingCount, 1);
    assert.equal(lobbyDetails?.session.disconnectedCount, 0);

    // Start Live — before student enters fullscreen, they remain Waiting (0 Joined)
    const live = await updateClassroomSessionStatusAsync(sessionId, 'Live');
    assert.equal(live.session?.status, 'Live');
    assert.equal(live.session?.waitingCount, 1);
    assert.equal(live.session?.joinedCount, 0);
    assert.equal(live.session?.disconnectedCount, 0);

    // Student enters exam in fullscreen -> Joined becomes 1, Waiting becomes 0, In Progress becomes 1
    const fsEntered = await markAttemptEnteredFullscreenAsync(joined.attempt.id);
    assert.equal(fsEntered.joinedCount, 1);
    assert.equal(fsEntered.waitingCount, 0);

    // 65s heartbeat gap stays In Progress (2-minute grace)
    const liveAttFields = fsMock.getCol('sessionAttempts').get(joined.attempt.id)!;
    liveAttFields.lastSeenAt = { integerValue: String(Date.now() - 65_000) };
    resetExamBackendForTests();

    const midLiveDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(midLiveDetails?.session.joinedCount, 1);
    assert.equal(midLiveDetails?.session.inProgressCount, 1);
    assert.equal(midLiveDetails?.session.disconnectedCount, 0);

    // Stop closes session and preserves graded result
    const stopped = await stopClassroomSessionEarlyAsync(sessionId);
    assert.equal(stopped.session?.status, 'Closed');

    const postStopDetails = await getClassroomSessionDetailsAsync(sessionId);
    assert.equal(postStopDetails?.session.status, 'Closed');
    assert.equal(postStopDetails?.results.length, 1);

    // Existing Live session never resets back to Waiting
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
    assert.equal(rechecked.session?.status, 'Live');
  } finally {
    globalThis.fetch = originalFetch;
    resetExamBackendForTests();
    cleanupExamTestFiles(storeFile);
    delete process.env.EXAM_STORE_FILENAME;
    delete process.env.FIRESTORE_REST_URL;
  }
});



