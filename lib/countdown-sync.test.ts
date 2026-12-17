import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClockOffsetMs,
  computeQuestionSecondsLeft,
  computeSynchronizedSecondsLeft,
} from './countdown-sync';

test('computeClockOffsetMs aligns skewed client clocks to serverNow', () => {
  assert.equal(computeClockOffsetMs(10_000, 8_500), 1_500);
  assert.equal(computeClockOffsetMs(10_000, 12_000), -2_000);
  assert.equal(computeClockOffsetMs(undefined, 12_000), 0);
});

test('faculty and student countdowns match identically even with skewed device clocks', () => {
  const authoritativeEndAt = 1_700_000_600_000;
  const trueServerNow = 1_700_000_000_000; // 600s left

  // Faculty device clock runs 1.4s fast; student device clock runs 2.3s slow
  const facultyClientNow = trueServerNow + 1_400;
  const studentClientNow = trueServerNow - 2_300;

  const facultyOffset = computeClockOffsetMs(trueServerNow, facultyClientNow);
  const studentOffset = computeClockOffsetMs(trueServerNow, studentClientNow);

  // Advance real time by 17.5s on both devices simultaneously
  const elapsed = 17_500;
  const facultyRemaining = computeSynchronizedSecondsLeft({
    durationEndAt: authoritativeEndAt,
    clockOffsetMs: facultyOffset,
    fallbackDurationMinutes: 10,
    status: 'Live',
    clientNow: facultyClientNow + elapsed,
  });

  const studentRemaining = computeSynchronizedSecondsLeft({
    durationEndAt: authoritativeEndAt,
    clockOffsetMs: studentOffset,
    fallbackDurationMinutes: 10,
    status: 'in_progress',
    clientNow: studentClientNow + elapsed,
  });

  assert.equal(facultyRemaining, 583);
  assert.equal(studentRemaining, 583);
  assert.equal(facultyRemaining, studentRemaining);
});

test('waiting mode pauses countdown at full exam duration and closed returns zero', () => {
  assert.equal(
    computeSynchronizedSecondsLeft({
      durationEndAt: null,
      fallbackDurationMinutes: 25,
      status: 'Waiting for Students',
      clientNow: 1_700_000_000_000,
    }),
    1500
  );

  assert.equal(
    computeSynchronizedSecondsLeft({
      durationEndAt: 1_700_000_999_000,
      fallbackDurationMinutes: 25,
      status: 'Closed',
      clientNow: 1_700_000_000_000,
    }),
    0
  );
});

test('computeQuestionSecondsLeft pauses while waiting and tracks server deadline when live', () => {
  assert.equal(
    computeQuestionSecondsLeft({
      questionDeadline: 0,
      fallbackSeconds: 45,
      status: 'waiting',
      clientNow: 1000,
    }),
    45
  );

  const serverNow = 500_000;
  const questionDeadline = serverNow + 30_000;
  const offset = computeClockOffsetMs(serverNow, 495_000); // client 5s behind
  assert.equal(
    computeQuestionSecondsLeft({
      questionDeadline,
      clockOffsetMs: offset,
      fallbackSeconds: 30,
      status: 'in_progress',
      clientNow: 495_000 + 12_400, // 17.6s left -> ceil = 18
    }),
    18
  );
});
