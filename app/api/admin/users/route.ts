import { NextRequest, NextResponse } from 'next/server';
import {
  listAllManagedUsers,
  verifySessionToken,
} from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function GET(req: NextRequest) {
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  }

  return NextResponse.json({ users: listAllManagedUsers() });
}
