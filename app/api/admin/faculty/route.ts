import { NextRequest, NextResponse } from 'next/server';
import {
  createFacultyAccountByAdminPersistentKv,
  listAllManagedUsersAsync,
  updateManagedUserByAdminAsync,
  verifySessionToken,
} from '@/lib/auth-backend';
import { extractAuthTokenFromRequest, verifyCookieCsrf } from '@/lib/auth-cookie';

function requireAdmin(req: NextRequest) {
  const token = extractAuthTokenFromRequest(req);
  const actor = verifySessionToken(token);
  if (!actor) {
    return { error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) };
  }
  if (actor.role !== 'admin') {
    return {
      error: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }),
    };
  }
  return { actor };
}

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  const faculty = (await listAllManagedUsersAsync()).filter((u) => u.role === 'teacher');
  return NextResponse.json({ faculty });
}

export async function POST(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      password?: string;
      department?: string;
    };

    const result = await createFacultyAccountByAdminPersistentKv({
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
      department: typeof body.department === 'string' ? body.department : undefined,
    });

    if (result.error || !result.user) {
      return NextResponse.json(
        { error: result.error ?? 'Unable to add faculty account.' },
        { status: result.status ?? 400 }
      );
    }

    return NextResponse.json({ faculty: result.user }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Invalid faculty payload.' },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!verifyCookieCsrf(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const auth = requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json()) as {
      userId?: string;
      action?: 'toggle_status' | 'reset_password' | 'delete_user' | 'set_role';
      newPassword?: string;
      role?: 'teacher' | 'student';
      department?: string;
    };

    if (
      !body.userId ||
      (body.action !== 'toggle_status' &&
        body.action !== 'reset_password' &&
        body.action !== 'delete_user' &&
        body.action !== 'set_role')
    ) {
      return NextResponse.json({ error: 'Invalid update request.' }, { status: 400 });
    }

    const result = await updateManagedUserByAdminAsync({
      userId: body.userId,
      action: body.action,
      newPassword: typeof body.newPassword === 'string' ? body.newPassword : undefined,
      role: body.role === 'teacher' || body.role === 'student' ? body.role : undefined,
      department: typeof body.department === 'string' ? body.department : undefined,
    });

    if (result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status ?? 400 }
      );
    }

    if (result.deletedUserId) {
      return NextResponse.json({ deletedUserId: result.deletedUserId });
    }

    if (!result.user) {
      return NextResponse.json({ error: 'Unable to update user account.' }, { status: 400 });
    }

    return NextResponse.json({ user: result.user });
  } catch {
    return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400 });
  }
}
