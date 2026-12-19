import { NextRequest, NextResponse } from 'next/server';
import { listStudentAttemptHistoryAsync } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function GET(req: NextRequest) {
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'student') {
      return NextResponse.json(
        { error: 'Student portal access required.' },
        { status: 403 }
      );
    }

    const queryRoll = req.nextUrl.searchParams.get('rollNo')?.trim() || undefined;
    const history = await listStudentAttemptHistoryAsync({
      studentId: actor.id,
      rollNo: actor.registrationNumber || queryRoll,
      email: actor.email,
      fallbackRollNos: queryRoll ? [queryRoll] : undefined,
    });
    return NextResponse.json({ history });
  } catch {
    return NextResponse.json(
      { error: 'Unable to load student examination history.' },
      { status: 500 }
    );
  }
}
