import { NextRequest, NextResponse } from 'next/server';
import { listStudentAttemptHistory } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function GET(req: NextRequest) {
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    const queryRoll = req.nextUrl.searchParams.get('rollNo')?.trim() ?? '';

    const effectiveRollNo =
      actor?.role === 'student' && actor.registrationNumber
        ? actor.registrationNumber
        : queryRoll;

    if (!effectiveRollNo) {
      return NextResponse.json({ history: [] });
    }

    const history = listStudentAttemptHistory(effectiveRollNo);
    return NextResponse.json({ history });
  } catch {
    return NextResponse.json(
      { error: 'Unable to load student examination history.' },
      { status: 500 }
    );
  }
}
