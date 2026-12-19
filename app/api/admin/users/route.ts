import { NextRequest, NextResponse } from 'next/server';
import {
  listAllManagedUsersAsync,
  syncCachedFacultyRolesByAdminAsync,
  verifySessionToken,
  type AuthRole,
} from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

export async function GET(req: NextRequest) {
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  }

  return NextResponse.json({ users: await listAllManagedUsersAsync() });
}

export async function POST(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (actor.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      entries?: Array<{ email?: string; name?: string; department?: string; role?: AuthRole }>;
    };
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const users = await syncCachedFacultyRolesByAdminAsync(entries);
    return NextResponse.json({ users });
  } catch {
    return NextResponse.json({ error: 'Invalid sync payload.' }, { status: 400 });
  }
}
