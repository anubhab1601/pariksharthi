import { NextRequest, NextResponse } from 'next/server';
import {
  claimInitialAdminPersistentAsync,
  getAdminSetupStatusAsync,
} from '@/lib/auth-backend';
import { attachSessionCookie } from '@/lib/auth-cookie';

export async function GET() {
  return NextResponse.json(await getAdminSetupStatusAsync());
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      email?: string;
      password?: string;
      confirmPassword?: string;
      name?: string;
    };

    if (
      typeof body.password !== 'string' ||
      typeof body.confirmPassword !== 'string' ||
      body.password !== body.confirmPassword
    ) {
      return NextResponse.json({ error: 'Passwords do not match.' }, { status: 400 });
    }

    const result = await claimInitialAdminPersistentAsync({
      email: typeof body.email === 'string' ? body.email : '',
      password: body.password,
      name: typeof body.name === 'string' ? body.name : undefined,
    });

    if (result.error || !result.user || !result.token) {
      return NextResponse.json(
        { error: result.error ?? 'Unable to configure administrator account.' },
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
      { error: 'Invalid administrator setup payload.' },
      { status: 400 }
    );
  }
}
