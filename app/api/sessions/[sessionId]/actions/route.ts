import { NextRequest, NextResponse } from 'next/server';
import {
  getClassroomSessionDetails,
  performTeacherAttemptAction,
} from '@/lib/exam-backend';
import { verifyCookieCsrf } from '@/lib/auth-cookie';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const { sessionId } = await context.params;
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

    const result = performTeacherAttemptAction({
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

    const updated = getClassroomSessionDetails(sessionId);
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
