import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getSessionOwnerMetaAsync, issueDynamicQRTokenAsync } from '@/lib/exam-backend';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return NextResponse.json(
        { error: 'Faculty or administrator access required.' },
        { status: 403 }
      );
    }

    const { sessionId } = await context.params;
    const ownerMeta = await getSessionOwnerMetaAsync(sessionId);
    if (
      ownerMeta &&
      actor.role === 'teacher' &&
      ownerMeta.teacherEmail &&
      ownerMeta.teacherEmail.toLowerCase() !== actor.email.toLowerCase()
    ) {
      return NextResponse.json(
        { error: 'You do not have permission to generate QR codes for this session.' },
        { status: 403 }
      );
    }

    const manualRefresh = req.nextUrl.searchParams.get('manual') === '1';
    const issued = await issueDynamicQRTokenAsync(sessionId, { manualRefresh });
    if (issued.error || !issued.token) {
      const notFound = /not found/i.test(issued.error ?? '');
      const isClosed = /closed/i.test(issued.error ?? '');
      return NextResponse.json(
        {
          ...(isClosed ? { code: 'SESSION_CLOSED' } : {}),
          error: issued.error ?? 'Unable to generate classroom QR token.',
        },
        {
          status: notFound ? 404 : isClosed ? 409 : 400,
          headers: { 'Cache-Control': 'no-store, max-age=0' },
        }
      );
    }

    const originHeader =
      req.headers.get('origin') ||
      (req.headers.get('host') ? `${req.headers.get('x-forwarded-proto') || 'https'}://${req.headers.get('host')}` : '') ||
      process.env.APP_URL ||
      'https://pariksharthi.edu';

    const joinUrl = `${originHeader.replace(/\/$/, '')}/student/join?token=${encodeURIComponent(
      issued.token
    )}`;

    const tokenOnly = req.nextUrl.searchParams.get('tokenOnly') === '1';

    const qrDataUrl = tokenOnly
      ? undefined
      : await QRCode.toDataURL(joinUrl, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 480,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });

    return NextResponse.json(
      {
        token: issued.token,
        joinUrl,
        ...(qrDataUrl ? { qrDataUrl } : {}),
        expiresAt: issued.expiresAt,
        serverNow: issued.serverNow,
        ttlSeconds: issued.ttlSeconds,
        ...(issued.session ? { session: issued.session } : {}),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to generate classroom QR image.' },
      { status: 500 }
    );
  }
}
