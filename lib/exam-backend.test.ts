import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createOrStartClassroomSession,
  deleteClassroomSessionsByExamId,
  getClassroomSessionDetails,
  issueDynamicQRToken,
  joinSessionWithQRToken,
  resetExamBackendForTests,
  updateClassroomSessionStatus,
} from './exam-backend';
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
