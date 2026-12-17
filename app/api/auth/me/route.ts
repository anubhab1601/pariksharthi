import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function GET(req: NextRequest) {
  const token = extractAuthTokenFromRequest(req);
  const user = verifySessionToken(token);
  if (!user || !token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ user, token });
}
