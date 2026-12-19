import { NextRequest, NextResponse } from 'next/server';
import { getAttemptStateAsync, submitAttemptExplicitlyAsync } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'student') {
    return NextResponse.json({ error: 'Student access required.' }, { status: 403 });
  }

  const { attemptId } = await context.params;
  const existingAttempt = await getAttemptStateAsync(attemptId);
  if (existingAttempt) {
    const isOwner =
      existingAttempt.studentId === actor.id ||
      (Boolean(actor.registrationNumber) && existingAttempt.rollNo === actor.registrationNumber);
    if (!isOwner) {
      return NextResponse.json(
        { error: 'You do not have permission to submit this examination attempt.' },
        { status: 403 }
      );
    }
  }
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

  const result = await submitAttemptExplicitlyAsync(attemptId, lastAnswer);
  if (result.error || !result.attempt) {
    return NextResponse.json(
      { error: result.error ?? 'Failed to submit examination.' },
      { status: result.httpStatus ?? 404 }
    );
  }
  return NextResponse.json({ attempt: result.attempt });
}
