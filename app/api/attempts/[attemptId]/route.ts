import { NextRequest, NextResponse } from 'next/server';
import { getAttemptStateAsync } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'student') {
    return NextResponse.json(
      { error: 'Student access required to view an examination attempt.' },
      { status: 403 }
    );
  }

  const { attemptId } = await context.params;
  const attempt = await getAttemptStateAsync(attemptId);
  if (!attempt) {
    return NextResponse.json(
      { error: 'Examination attempt not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
  const isOwner =
    attempt.studentId === actor.id ||
    (Boolean(actor.registrationNumber) && attempt.rollNo === actor.registrationNumber);
  if (!isOwner) {
    return NextResponse.json(
      { error: 'You do not have permission to access this examination attempt.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
  return NextResponse.json(
    { attempt },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
