import { NextRequest, NextResponse } from 'next/server';
import { handleAttemptAction } from '@/lib/exam-backend';
import { AntiCheatViolationType } from '@/lib/types';

const ALLOWED_VIOLATIONS: AntiCheatViolationType[] = [
  'fullscreen_exit',
  'overlay_blur',
  'tab_switch',
  'split_screen',
  'copy_attempt',
];

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const { attemptId } = await context.params;
    const body = (await req.json()) as {
      questionId?: string;
      selectedDisplayIndices?: number[];
      action?: 'save' | 'next' | 'timeout' | 'tab_warning' | 'violation';
      violationType?: AntiCheatViolationType;
      violationDetail?: string;
    };

    const action = body.action ?? 'save';
    if (!['save', 'next', 'timeout', 'tab_warning', 'violation'].includes(action)) {
      return NextResponse.json({ error: 'Unsupported attempt action.' }, { status: 400 });
    }

    const violationType =
      body.violationType && ALLOWED_VIOLATIONS.includes(body.violationType)
        ? body.violationType
        : undefined;

    const result = handleAttemptAction({
      attemptId,
      questionId: body.questionId,
      selectedDisplayIndices: body.selectedDisplayIndices,
      action,
      violationType,
      violationDetail: typeof body.violationDetail === 'string' ? body.violationDetail : undefined,
    });

    if (result.error && !result.attempt) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus ?? 400 }
      );
    }

    if (result.error) {
      return NextResponse.json(
        { error: result.error, attempt: result.attempt },
        { status: result.httpStatus ?? 409 }
      );
    }

    return NextResponse.json({ attempt: result.attempt });
  } catch {
    return NextResponse.json({ error: 'Invalid answer payload.' }, { status: 400 });
  }
}
