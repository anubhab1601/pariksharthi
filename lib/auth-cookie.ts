import { NextRequest, NextResponse } from 'next/server';
import { extractBearerToken } from '@/lib/auth-backend';

export const SESSION_COOKIE_NAME = 'pariksharthi_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function isSecureRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.nextUrl.protocol === 'https:';
}

function formatCookieHeader(value: string, maxAge: number, secure: boolean): string {
  const encoded = encodeURIComponent(value);
  if (secure) {
    return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`;
  }
  return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
}

export function extractAuthTokenFromRequest(req: NextRequest): string | null {
  const bearer = extractBearerToken(req.headers.get('authorization'));
  if (bearer) return bearer;
  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value?.trim();
  return cookieVal || null;
}

/**
 * Verifies Origin / X-Requested-With on cookie-authenticated state-changing requests
 * to guard against cross-site request forgery.
 */
export function verifyCookieCsrf(req: NextRequest): boolean {
  const hasBearer = Boolean(extractBearerToken(req.headers.get('authorization')));
  if (hasBearer) return true;

  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value?.trim());
  if (!hasSessionCookie) return true;

  const requestedWith = req.headers.get('x-requested-with')?.trim().toLowerCase();
  if (requestedWith === 'xmlhttprequest') return true;

  const origin = req.headers.get('origin')?.trim();
  if (!origin) return false;

  const expectedHost = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (!expectedHost) return false;

  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export function attachSessionCookie(
  res: NextResponse,
  req: NextRequest,
  token: string
): NextResponse {
  const secure = isSecureRequest(req);
  res.headers.append(
    'Set-Cookie',
    formatCookieHeader(token, SESSION_MAX_AGE_SECONDS, secure)
  );
  return res;
}

export function clearSessionCookie(res: NextResponse, req: NextRequest): NextResponse {
  const secure = isSecureRequest(req);
  res.headers.append('Set-Cookie', formatCookieHeader('', 0, secure));
  return res;
}
