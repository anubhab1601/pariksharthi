import { NextRequest, NextResponse } from 'next/server';
import {
  getTeacherStudentResultDetailAsync,
  updateTeacherStudentResultEvaluationAsync,
} from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const examId = req.nextUrl.searchParams.get('examId')?.trim() || undefined;
    const sessionId = req.nextUrl.searchParams.get('sessionId')?.trim() || undefined;

    const detail = await getTeacherStudentResultDetailAsync({
      idOrStudentId: decodeURIComponent(id),
      examId,
      sessionId,
    });

    if (!detail.found) {
      return NextResponse.json(
        { error: 'Student result record not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json(detail);
  } catch {
    return NextResponse.json(
      { error: 'Unable to load student result record.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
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

    const { id } = await context.params;
    const body = (await req.json()) as {
      examId?: string;
      sessionId?: string;
      teacherFeedback?: string;
      updatedMarks?: Record<string, number>;
    };

    const updated = await updateTeacherStudentResultEvaluationAsync({
      idOrStudentId: decodeURIComponent(id),
      examId: body.examId,
      sessionId: body.sessionId,
      teacherFeedback: body.teacherFeedback ?? '',
      updatedMarks: body.updatedMarks,
    });

    if (!updated.ok || !updated.result) {
      return NextResponse.json(
        { error: updated.error ?? 'Unable to save evaluation.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ result: updated.result });
  } catch {
    return NextResponse.json(
      { error: 'Invalid evaluation update payload.' },
      { status: 400 }
    );
  }
}
