import { NextRequest, NextResponse } from 'next/server';
import {
  getAttemptStateAsync,
  leaveWaitingAttemptAsync,
  markAttemptEnteredFullscreenAsync,
} from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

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

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'student') {
    return NextResponse.json(
      { error: 'Student access required to leave an examination lobby.' },
      { status: 403 }
    );
  }

  const { attemptId } = await context.params;
  const attempt = await getAttemptStateAsync(attemptId);
  if (!attempt) {
    return NextResponse.json(
      { ok: true, joinedCount: 0, waitingCount: 0 },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
  const isOwner =
    attempt.studentId === actor.id ||
    (Boolean(actor.registrationNumber) && attempt.rollNo === actor.registrationNumber);
  if (!isOwner) {
    return NextResponse.json(
      { error: 'You do not have permission to modify this examination attempt.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const result = await leaveWaitingAttemptAsync(attemptId);
  if (result.error) {
    return NextResponse.json(
      { error: result.error },
      {
        status: result.httpStatus ?? 409,
        headers: { 'Cache-Control': 'no-store, max-age=0' },
      }
    );
  }
  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'student') {
    return NextResponse.json(
      { error: 'Student access required to update an examination attempt.' },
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
      { error: 'You do not have permission to update this examination attempt.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { enteredFullscreen?: boolean };
    if (!body?.enteredFullscreen) {
      return NextResponse.json({ attempt }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
    }
    const result = await markAttemptEnteredFullscreenAsync(attemptId);
    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        {
          status: result.httpStatus ?? 409,
          headers: { 'Cache-Control': 'no-store, max-age=0' },
        }
      );
    }
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to update fullscreen exam status.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
