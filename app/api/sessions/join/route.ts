import { NextRequest, NextResponse } from 'next/server';
import { joinSessionWithQRTokenAsync } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';
import {
  extractRegNoFromStudentEmail,
  isGenericRollPlaceholder,
  isNamePlaceholderOrRegNo,
} from '@/lib/candidate-label';

export async function POST(req: NextRequest) {
  try {
    const authToken = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(authToken);
    if (!actor) {
      return NextResponse.json(
        {
          code: 'AUTH_REQUIRED',
          error: 'Please sign in with your Student account before joining an examination.',
        },
        { status: 401 }
      );
    }
    if (actor.role !== 'student') {
      return NextResponse.json(
        {
          code: 'STUDENT_ONLY',
          error: 'Only Student accounts can join and attempt examinations.',
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      token?: string;
      studentId?: string;
      studentName?: string;
      rollNo?: string;
    };

    if (!body.token || typeof body.token !== 'string') {
      return NextResponse.json(
        {
          code: 'QR_MISSING',
          error: 'Please scan or enter the active classroom QR code.',
        },
        { status: 400 }
      );
    }

    const resolvedStudentId = actor.id;
    const emailRegNo = extractRegNoFromStudentEmail(actor.email);
    const bodyRollNo = body.rollNo?.trim() || '';
    const resolvedRollNo =
      (actor.registrationNumber && !isGenericRollPlaceholder(actor.registrationNumber)
        ? actor.registrationNumber
        : '') ||
      emailRegNo ||
      (!isGenericRollPlaceholder(bodyRollNo) ? bodyRollNo : '') ||
      'CGU-STUDENT';

    const actorNameClean = (actor.name || '').trim();
    const bodyNameClean = typeof body.studentName === 'string' ? body.studentName.trim() : '';
    const resolvedStudentName = !isNamePlaceholderOrRegNo(
      actorNameClean,
      resolvedRollNo,
      actor.email
    )
      ? actorNameClean
      : !isNamePlaceholderOrRegNo(bodyNameClean, resolvedRollNo, actor.email)
        ? bodyNameClean
        : 'Student';

    const forwardedFor = req.headers.get('x-forwarded-for') || 'client';
    const result = await joinSessionWithQRTokenAsync({
      rawToken: body.token,
      studentId: resolvedStudentId,
      studentName: resolvedStudentName,
      rollNo: resolvedRollNo,
      clientKey: `${forwardedFor}:${resolvedStudentId}`,
    });

    if (result.error || !result.attempt) {
      return NextResponse.json(
        { code: result.code ?? 'JOIN_FAILED', error: result.error },
        { status: result.httpStatus ?? 400 }
      );
    }

    return NextResponse.json({ attempt: result.attempt });
  } catch {
    return NextResponse.json(
      { error: 'Unable to validate classroom QR code.' },
      { status: 400 }
    );
  }
}
