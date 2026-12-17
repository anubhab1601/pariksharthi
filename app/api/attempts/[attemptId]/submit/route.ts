import { NextRequest, NextResponse } from 'next/server';
import { submitAttemptExplicitly } from '@/lib/exam-backend';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { attemptId } = await context.params;
  let lastAnswer: { questionId?: string; selectedDisplayIndices?: number[] } | undefined;
  try {
    const raw = await req.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as {
        questionId?: string;
        selectedDisplayIndices?: number[];
      };
      lastAnswer = {
        questionId: typeof parsed.questionId === 'string' ? parsed.questionId : undefined,
        selectedDisplayIndices: Array.isArray(parsed.selectedDisplayIndices)
          ? parsed.selectedDisplayIndices
          : undefined,
      };
    }
  } catch {
    // Optional body; proceed with submission
  }

  const result = submitAttemptExplicitly(attemptId, lastAnswer);
  if (result.error || !result.attempt) {
    return NextResponse.json(
      { error: result.error ?? 'Failed to submit examination.' },
      { status: result.httpStatus ?? 404 }
    );
  }
  return NextResponse.json({ attempt: result.attempt });
}
