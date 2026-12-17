import { ClassroomSessionStatus } from './types';

/**
 * Computes client-to-server clock offset (in ms) so faculty and student
 * countdown timers align with the exact authoritative server clock.
 */
export function computeClockOffsetMs(
  serverNow?: number | null,
  clientNow: number = Date.now()
): number {
  if (typeof serverNow !== 'number' || !Number.isFinite(serverNow)) {
    return 0;
  }
  return serverNow - clientNow;
}

/**
 * Computes the exact synchronized remaining seconds for both faculty displays
 * and student exam timers using the shared server `durationEndAt` deadline.
 */
export function computeSynchronizedSecondsLeft(params: {
  durationEndAt: number | null;
  clockOffsetMs?: number;
  fallbackDurationMinutes: number;
  status: ClassroomSessionStatus | 'waiting' | 'in_progress' | 'submitted';
  clientNow?: number;
}): number {
  const {
    durationEndAt,
    clockOffsetMs = 0,
    fallbackDurationMinutes,
    status,
    clientNow = Date.now(),
  } = params;

  if (status === 'Closed' || status === 'submitted') {
    return 0;
  }

  const pausedSeconds = Math.max(60, Math.round(fallbackDurationMinutes * 60));

  if (status === 'Waiting for Students' || status === 'waiting' || durationEndAt === null || durationEndAt <= 0) {
    return pausedSeconds;
  }

  const alignedServerNow = clientNow + clockOffsetMs;
  return Math.max(0, Math.ceil((durationEndAt - alignedServerNow) / 1000));
}

/**
 * Computes remaining seconds for an individual question deadline using the
 * server-aligned clock so timer transitions align cleanly with the server.
 */
export function computeQuestionSecondsLeft(params: {
  questionDeadline: number;
  clockOffsetMs?: number;
  fallbackSeconds: number;
  status: 'waiting' | 'in_progress' | 'submitted';
  clientNow?: number;
}): number {
  const {
    questionDeadline,
    clockOffsetMs = 0,
    fallbackSeconds,
    status,
    clientNow = Date.now(),
  } = params;

  if (status === 'submitted') return 0;
  if (status === 'waiting' || !questionDeadline || questionDeadline <= 0) {
    return Math.max(1, fallbackSeconds);
  }
  const alignedServerNow = clientNow + clockOffsetMs;
  return Math.max(0, Math.ceil((questionDeadline - alignedServerNow) / 1000));
}
