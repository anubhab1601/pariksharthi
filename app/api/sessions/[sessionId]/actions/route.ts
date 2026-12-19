import { NextRequest, NextResponse } from 'next/server';
import {
  getClassroomSessionDetailsAsync,
  performTeacherAttemptActionAsync,
} from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return NextResponse.json(
        { error: 'Faculty or administrator access required.' },
        { status: 403 }
      );
    }

    const { sessionId } = await context.params;
    const existing = await getClassroomSessionDetailsAsync(sessionId);
    if (!existing) {
      return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
    }
    if (
      actor.role === 'teacher' &&
      existing.session.teacherEmail &&
      existing.session.teacherEmail.toLowerCase() !== actor.email.toLowerCase()
    ) {
      return NextResponse.json(
        { error: 'You do not have permission to manage students in this session.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      action?: 'clear_flags' | 'send_warning' | 'force_submit';
      attemptId?: string;
      studentId?: string;
      message?: string;
    };

    if (
      !body.action ||
      !['clear_flags', 'send_warning', 'force_submit'].includes(body.action)
    ) {
      return NextResponse.json({ error: 'Invalid faculty action.' }, { status: 400 });
    }

    const result = await performTeacherAttemptActionAsync({
      sessionId,
      attemptId: body.attemptId,
      studentId: body.studentId,
      action: body.action,
      message: body.message,
    });

    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus ?? 400 }
      );
    }

    const updated = await getClassroomSessionDetailsAsync(sessionId);
    return NextResponse.json({
      ok: true,
      session: updated?.session,
      liveStudents: updated?.liveStudents ?? [],
      activityLogs: updated?.activityLogs ?? [],
    });
  } catch {
    return NextResponse.json({ error: 'Invalid faculty action payload.' }, { status: 400 });
  }
}
