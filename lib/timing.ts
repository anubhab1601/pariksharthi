import { Question } from './types';

export interface QuestionTimingAllocation {
  valid: boolean;
  error?: string;
  totalExamSeconds: number;
  customTimedCount: number;
  untimedCount: number;
  customSecondsSum: number;
  remainingSeconds: number;
  allocatedSumSeconds: number;
  perQuestionSeconds: Record<string, number>;
}

/**
 * Resolves effective per-question time limits in seconds.
 * - Custom-timed questions use their explicit `timeLimitSeconds` (> 0).
 * - Untimed questions receive an equal share of remaining exam duration.
 * - Rejects configurations where custom timings exceed total exam duration or leave < 5s per untimed question.
 */
export function resolveQuestionTimings(
  questions: Question[],
  durationMinutes: number
): QuestionTimingAllocation {
  const safeMinutes = Math.max(1, Number.isFinite(durationMinutes) ? durationMinutes : 30);
  const totalExamSeconds = Math.round(safeMinutes * 60);
  const perQuestionSeconds: Record<string, number> = {};

  if (questions.length === 0) {
    return {
      valid: true,
      totalExamSeconds,
      customTimedCount: 0,
      untimedCount: 0,
      customSecondsSum: 0,
      remainingSeconds: totalExamSeconds,
      allocatedSumSeconds: 0,
      perQuestionSeconds,
    };
  }

  const customQuestions: Question[] = [];
  const untimedQuestions: Question[] = [];
  let customSecondsSum = 0;

  for (const q of questions) {
    const custom =
      typeof q.timeLimitSeconds === 'number' &&
      Number.isFinite(q.timeLimitSeconds) &&
      q.timeLimitSeconds > 0
        ? Math.round(q.timeLimitSeconds)
        : 0;
    if (custom > 0) {
      customQuestions.push(q);
      customSecondsSum += custom;
      perQuestionSeconds[q.id] = custom;
    } else {
      untimedQuestions.push(q);
    }
  }

  if (customSecondsSum > totalExamSeconds) {
    return {
      valid: false,
      error: `Custom question timings (${customSecondsSum}s) exceed the total exam duration (${totalExamSeconds}s).`,
      totalExamSeconds,
      customTimedCount: customQuestions.length,
      untimedCount: untimedQuestions.length,
      customSecondsSum,
      remainingSeconds: Math.max(0, totalExamSeconds - customSecondsSum),
      allocatedSumSeconds: customSecondsSum,
      perQuestionSeconds,
    };
  }

  const remainingSeconds = totalExamSeconds - customSecondsSum;
  if (untimedQuestions.length > 0) {
    const basePerUntimed = Math.floor(remainingSeconds / untimedQuestions.length);
    if (basePerUntimed < 5) {
      return {
        valid: false,
        error: `Remaining time (${remainingSeconds}s) leaves less than 5 seconds per untimed question (${untimedQuestions.length} questions).`,
        totalExamSeconds,
        customTimedCount: customQuestions.length,
        untimedCount: untimedQuestions.length,
        customSecondsSum,
        remainingSeconds,
        allocatedSumSeconds: customSecondsSum,
        perQuestionSeconds,
      };
    }

    const remainder = remainingSeconds % untimedQuestions.length;
    untimedQuestions.forEach((q, idx) => {
      perQuestionSeconds[q.id] = basePerUntimed + (idx < remainder ? 1 : 0);
    });
  }

  const allocatedSumSeconds = Object.values(perQuestionSeconds).reduce((acc, s) => acc + s, 0);

  return {
    valid: true,
    totalExamSeconds,
    customTimedCount: customQuestions.length,
    untimedCount: untimedQuestions.length,
    customSecondsSum,
    remainingSeconds,
    allocatedSumSeconds,
    perQuestionSeconds,
  };
}

export function formatSecondsCompact(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
