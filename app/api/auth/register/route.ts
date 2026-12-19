import { NextRequest, NextResponse } from 'next/server';
import { registerStudentAccountPersistentKv } from '@/lib/auth-backend';
import { attachSessionCookie } from '@/lib/auth-cookie';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      registrationNumber?: string;
      password?: string;
      confirmPassword?: string;
    };

    if (
      typeof body.password !== 'string' ||
      typeof body.confirmPassword !== 'string' ||
      body.password !== body.confirmPassword
    ) {
      return NextResponse.json({ error: 'Passwords do not match.' }, { status: 400 });
    }

    const result = await registerStudentAccountPersistentKv({
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      registrationNumber:
        typeof body.registrationNumber === 'string' ? body.registrationNumber : '',
      password: body.password,
    });

    if (result.error || !result.user || !result.token) {
      return NextResponse.json(
        { error: result.error ?? 'Unable to register student account.' },
        { status: result.status ?? 400 }
      );
    }

    const res = NextResponse.json(
      { user: result.user, token: result.token },
      { status: 201 }
    );
    return attachSessionCookie(res, req, result.token);
  } catch {
    return NextResponse.json(
      { error: 'Invalid registration payload.' },
      { status: 400 }
    );
  }
}
