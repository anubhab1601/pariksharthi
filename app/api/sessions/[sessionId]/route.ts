import { NextRequest, NextResponse } from 'next/server';
import {
  getClassroomSessionDetails,
  stopClassroomSessionEarly,
  toggleSessionResultsPublished,
  updateClassroomSessionStatus,
  updateSessionAutoRelease,
} from '@/lib/exam-backend';
import { ClassroomSessionStatus } from '@/lib/types';
import { verifyCookieCsrf } from '@/lib/auth-cookie';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { sessionId } = await context.params;
    const details = getClassroomSessionDetails(sessionId);
    if (!details) {
      return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
    }
    return NextResponse.json(details);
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
    const { sessionId } = await context.params;
    const body = (await req.json()) as {
      status?: ClassroomSessionStatus;
      stopEarly?: boolean;
      resultsPublished?: boolean;
      autoReleaseResultsOnEnd?: boolean;
    };

    if (body.stopEarly || body.status === 'Closed') {
      const stopped = stopClassroomSessionEarly(sessionId);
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
      latestSession = updateSessionAutoRelease(sessionId, body.autoReleaseResultsOnEnd);
      if (!latestSession) {
        return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
      }
    }

    if (typeof body.resultsPublished === 'boolean') {
      latestSession = toggleSessionResultsPublished(sessionId, body.resultsPublished);
      if (!latestSession) {
        return NextResponse.json({ error: 'Classroom session not found.' }, { status: 404 });
      }
    }

    if (body.status === 'Waiting for Students' || body.status === 'Live') {
      const updated = updateClassroomSessionStatus(sessionId, body.status);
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
