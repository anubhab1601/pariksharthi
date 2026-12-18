import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createOrStartClassroomSession,
  deleteClassroomSessionsByExamId,
  getClassroomSessionDetails,
  getTeacherStudentResultDetail,
  issueDynamicQRToken,
  joinSessionWithQRToken,
  listPublishedResultsForStudent,
  listStudentAttemptHistory,
  resetExamBackendForTests,
  submitAttemptExplicitly,
  syncStudentIdentityInExamBackend,
  toggleSessionResultsPublished,
  updateClassroomSessionStatus,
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
