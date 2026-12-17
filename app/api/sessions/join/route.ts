import { NextRequest, NextResponse } from 'next/server';
import { joinSessionWithQRToken } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function POST(req: NextRequest) {
  try {
    const authToken = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(authToken);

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

    const resolvedStudentId =
      actor?.role === 'student' ? actor.id : body.studentId?.trim() || 'stu-1';
    const resolvedStudentName =
      actor?.role === 'student' ? actor.name : body.studentName?.trim() || 'Student Candidate';
    const resolvedRollNo =
      actor?.role === 'student' && actor.registrationNumber
        ? actor.registrationNumber
        : body.rollNo?.trim() || 'CGU-STUDENT';

    const forwardedFor = req.headers.get('x-forwarded-for') || 'client';
    const result = joinSessionWithQRToken({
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
