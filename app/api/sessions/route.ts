import { NextRequest, NextResponse } from 'next/server';
import {
  cleanupClosedClassroomSessionsAsync,
  createOrStartClassroomSessionAsync,
  deleteClassroomSessionsByExamIdAsync,
  listClassroomSessionsAsync,
  listDeletedExamIds,
} from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';
import { ClassroomSessionStatus, Examination, Question } from '@/lib/types';

export async function GET(req: NextRequest) {
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'admin' && actor.role !== 'teacher') {
      return NextResponse.json(
        { error: 'Faculty or administrator access required.' },
        { status: 403 }
      );
    }

    const queryTeacherEmail = req.nextUrl.searchParams.get('teacherEmail')?.trim().toLowerCase();
    const force = req.nextUrl.searchParams.get('fresh') === '1';

    if (actor.role === 'admin') {
      const sessions = await listClassroomSessionsAsync({
        teacherEmail: queryTeacherEmail || undefined,
        includeAll: !queryTeacherEmail,
        force,
      });
      return NextResponse.json(
        {
          sessions,
          deletedExamIds: listDeletedExamIds(),
        },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const sessions = await listClassroomSessionsAsync({
      teacherEmail: actor.email,
      force,
    });
    return NextResponse.json(
      {
        sessions,
        deletedExamIds: listDeletedExamIds(),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Unable to load classroom sessions.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'teacher') {
      return NextResponse.json(
        { error: 'Only faculty accounts can start classroom sessions.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      exam?: Examination;
      questions?: Question[];
      examId?: string;
      preferredSessionId?: string;
      teacherName?: string;
      teacherEmail?: string;
      status?: ClassroomSessionStatus;
    };

    const result = await createOrStartClassroomSessionAsync({
      ...body,
      teacherName: actor.name,
      teacherEmail: actor.email,
    });
    if (result.error || !result.session) {
      return NextResponse.json(
        { error: result.error ?? 'Unable to create classroom session.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ session: result.session }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload while creating classroom session.' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor || (actor.role !== 'teacher' && actor.role !== 'admin')) {
      return NextResponse.json({ error: 'Faculty or administrator authentication required.' }, { status: 401 });
    }

    const scope = req.nextUrl.searchParams.get('scope')?.trim();
    if (scope === 'completed') {
      const cleaned = await cleanupClosedClassroomSessionsAsync({
        actorEmail: actor.email,
        isAdmin: actor.role === 'admin',
      });
      return NextResponse.json({
        ok: true,
        deletedCount: cleaned.clearedSessions,
        clearedAttempts: cleaned.clearedAttempts,
      });
    }

    const examId = req.nextUrl.searchParams.get('examId')?.trim() || undefined;
    const sessionId = req.nextUrl.searchParams.get('sessionId')?.trim() || undefined;
    if (!examId && !sessionId) {
      return NextResponse.json({ error: 'Provide examId, sessionId, or scope=completed to delete.' }, { status: 400 });
    }

    const result = await deleteClassroomSessionsByExamIdAsync({
      examId,
      sessionId,
      actorEmail: actor.email,
      isAdmin: actor.role === 'admin',
    });

    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: result.httpStatus ?? 400 });
    }

    return NextResponse.json({ ok: true, deletedCount: result.deletedCount });
  } catch {
    return NextResponse.json(
      { error: 'Unable to remove classroom session.' },
      { status: 500 }
    );
  }
}
