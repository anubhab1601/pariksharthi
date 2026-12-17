import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { issueDynamicQRToken } from '@/lib/exam-backend';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { sessionId } = await context.params;
    const issued = issueDynamicQRToken(sessionId);
    if (issued.error || !issued.token) {
      return NextResponse.json(
        { error: issued.error ?? 'Unable to generate classroom QR token.' },
        { status: 400 }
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

    return NextResponse.json({
      token: issued.token,
      joinUrl,
      ...(qrDataUrl ? { qrDataUrl } : {}),
      expiresAt: issued.expiresAt,
      serverNow: issued.serverNow,
      ttlSeconds: issued.ttlSeconds,
      session: issued.session,
    });
  } catch {
    return NextResponse.json(
      { error: 'Failed to generate classroom QR image.' },
      { status: 500 }
    );
  }
}
