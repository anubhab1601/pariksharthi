import { NextRequest, NextResponse } from 'next/server';
import { getAttemptState } from '@/lib/exam-backend';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { attemptId } = await context.params;
  const attempt = getAttemptState(attemptId);
  if (!attempt) {
    return NextResponse.json({ error: 'Examination attempt not found.' }, { status: 404 });
  }
  return NextResponse.json({ attempt });
}
