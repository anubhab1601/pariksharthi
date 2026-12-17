import { NextRequest, NextResponse } from 'next/server';
import { authenticateUserPersistent } from '@/lib/auth-backend';
import { attachSessionCookie } from '@/lib/auth-cookie';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      email?: string;
      password?: string;
    };

    const result = await authenticateUserPersistent({
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
    });

    if (result.error || !result.user || !result.token) {
      return NextResponse.json(
        { error: result.error ?? 'Invalid email address or password.' },
        { status: result.status ?? 401 }
      );
    }

    const res = NextResponse.json({ user: result.user, token: result.token });
    return attachSessionCookie(res, req, result.token);
  } catch {
    return NextResponse.json(
      { error: 'Invalid login payload.' },
      { status: 400 }
    );
  }
}
