import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function POST(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(res, req);
}
