import { NextRequest, NextResponse } from 'next/server';
import {
  getClassroomSessionDetailsAsync,
  stopClassroomSessionEarlyAsync,
  toggleSessionResultsPublishedAsync,
  updateClassroomSessionStatusAsync,
  updateSessionAutoReleaseAsync,
} from '@/lib/exam-backend';
import { ClassroomSessionStatus } from '@/lib/types';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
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

    const { sessionId } = await context.params;
    const details = await getClassroomSessionDetailsAsync(sessionId);
    if (!details) {
      return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
    }
    if (
      actor.role === 'teacher' &&
      details.session.teacherEmail &&
      details.session.teacherEmail.toLowerCase() !== actor.email.toLowerCase()
    ) {
      return NextResponse.json(
        { error: 'You do not have permission to view this classroom session.' },
        { status: 403 }
      );
    }
    return NextResponse.json(details, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to load classroom session details.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
        { error: 'You do not have permission to modify this classroom session.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      status?: ClassroomSessionStatus;
      stopEarly?: boolean;
      resultsPublished?: boolean;
      autoReleaseResultsOnEnd?: boolean;
    };

    if (body.stopEarly || body.status === 'Closed') {
      const stopped = await stopClassroomSessionEarlyAsync(sessionId);
      if (stopped.error || !stopped.session) {
        return NextResponse.json(
          { error: stopped.error ?? 'Classroom session not found.' },
          { status: 404 }
        );
      }
      return NextResponse.json({
        session: stopped.session,
        liveStudents: stopped.liveStudents,
        activityLogs: stopped.activityLogs,
      });
    }

    let latestSession = null;

    if (typeof body.autoReleaseResultsOnEnd === 'boolean') {
      latestSession = await updateSessionAutoReleaseAsync(sessionId, body.autoReleaseResultsOnEnd);
      if (!latestSession) {
        return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
      }
    }

    if (typeof body.resultsPublished === 'boolean') {
      latestSession = await toggleSessionResultsPublishedAsync(sessionId, body.resultsPublished);
      if (!latestSession) {
        return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
      }
    }

    if (body.status === 'Waiting for Students' || body.status === 'Live') {
      const updated = await updateClassroomSessionStatusAsync(sessionId, body.status);
      if (updated.error || !updated.session) {
        return NextResponse.json(
          { error: updated.error ?? 'Failed to update session status.' },
          { status: 404 }
        );
      }
      latestSession = updated.session;
    }

    if (latestSession) {
      return NextResponse.json({ session: latestSession });
    }

    return NextResponse.json({ error: 'No valid update fields supplied.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Invalid session update request.' }, { status: 400 });
  }
}
