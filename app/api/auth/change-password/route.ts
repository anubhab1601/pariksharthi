import { NextRequest, NextResponse } from 'next/server';
import {
  changeAuthenticatedPasswordPersistentAsync,
  verifySessionToken,
} from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function POST(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      currentPassword?: string;
      newPassword?: string;
      confirmPassword?: string;
    };

    if (
      typeof body.newPassword !== 'string' ||
      typeof body.confirmPassword !== 'string' ||
      body.newPassword !== body.confirmPassword
    ) {
      return NextResponse.json({ error: 'New passwords do not match.' }, { status: 400 });
    }

    const result = await changeAuthenticatedPasswordPersistentAsync({
      actor,
      currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
      newPassword: body.newPassword,
    });

    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status ?? 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid password change payload.' }, { status: 400 });
  }
}
