import { NextRequest, NextResponse } from 'next/server';
import {
  updateAuthenticatedUserProfileAsync,
  verifySessionToken,
} from '@/lib/auth-backend';
import {
  attachSessionCookie,
  extractAuthTokenFromRequest,
  verifyCookieCsrf,
} from '@/lib/auth-cookie';
import { syncStudentIdentityInExamBackendAsync } from '@/lib/exam-backend';

export async function GET(req: NextRequest) {
  const token = extractAuthTokenFromRequest(req);
  const user = verifySessionToken(token);
  if (!user || !token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ user, token });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor || !token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      name?: string;
      registrationNumber?: string;
      department?: string;
    };

    const result = await updateAuthenticatedUserProfileAsync({
      actor,
      name: typeof body.name === 'string' ? body.name : undefined,
      registrationNumber:
        typeof body.registrationNumber === 'string' ? body.registrationNumber : undefined,
      department: typeof body.department === 'string' ? body.department : undefined,
    });

    if (result.error || !result.user || !result.token) {
      return NextResponse.json(
        { error: result.error ?? 'Unable to update profile.' },
        { status: result.status ?? 400 }
      );
    }

    if (result.user.role === 'student') {
      await syncStudentIdentityInExamBackendAsync({
        studentId: result.user.id,
        studentName: result.user.name,
        rollNo: result.user.registrationNumber,
      });
    }

    const res = NextResponse.json({ user: result.user, token: result.token });
    return attachSessionCookie(res, req, result.token);
  } catch {
    return NextResponse.json({ error: 'Invalid profile update payload.' }, { status: 400 });
  }
}
