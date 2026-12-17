import { NextRequest, NextResponse } from 'next/server';
import { listStudentAttemptHistory } from '@/lib/exam-backend';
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

    const effectiveRollNo = actor.registrationNumber || '';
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
