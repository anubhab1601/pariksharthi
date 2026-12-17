'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, AlertTriangle, Loader2, CheckCircle2 } from 'lucide-react';

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCaptchaCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CAPTCHA_CHARS[Math.floor(Math.random() * CAPTCHA_CHARS.length)];
  }
  return code;
}

export function CaptchaCanvas({
  code,
  onRefresh,
}: {
  code: string;
  onRefresh: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#F4F6FA';
    ctx.fillRect(0, 0, w, h);

    // Subtle distortion grid lines
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = i % 2 === 0 ? '#CBD5E1' : '#94A3B8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.random() * h);
      ctx.lineTo(w, Math.random() * h);
      ctx.stroke();
    }

    // Subtle noise dots
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
    }

    // Draw each character clearly with slight rotation
    const startX = 22;
    const stepX = (w - 44) / Math.max(1, code.length);
    for (let i = 0; i < code.length; i++) {
      const char = code[i];
      ctx.save();
      const x = startX + i * stepX + stepX * 0.35;
      const y = h / 2 + 9;
      const angle = (Math.random() - 0.5) * 0.32;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = 'bold 26px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillStyle = i % 2 === 0 ? '#1E3A8A' : '#0F172A';
      ctx.textAlign = 'center';
      ctx.fillText(char, 0, 0);
      ctx.restore();
    }
  }, [code]);

  return (
    <div className="flex items-center gap-3">
      <canvas
        ref={canvasRef}
        width={220}
        height={60}
        aria-label="Security captcha image"
        className="rounded border border-outline-variant bg-surface shrink-0"
      />
      <button
        type="button"
        onClick={onRefresh}
        aria-label="Generate new captcha"
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface hover:bg-surface-container-low"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Refresh</span>
      </button>
    </div>
  );
}

interface ExamCaptchaModalProps {
  open: boolean;
  examTitle: string;
  secondsLeftLabel?: string;
  answeredCount: number;
  totalQuestions: number;
  submitting?: boolean;
  onCancel: () => void;
  onConfirmSubmit: () => void;
}

export function ExamCaptchaModal({
  open,
  examTitle,
  secondsLeftLabel,
  answeredCount,
  totalQuestions,
  submitting = false,
  onCancel,
  onConfirmSubmit,
}: ExamCaptchaModalProps) {
  const [captchaCode, setCaptchaCode] = useState<string>(() => generateCaptchaCode());
  const [inputValue, setInputValue] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const regenerate = useCallback(() => {
    setCaptchaCode(generateCaptchaCode());
    setInputValue('');
    setErrorMsg(null);
  }, []);

  if (!open) return null;

  const handleVerifyAndSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputValue.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg('Enter the captcha characters shown above to submit early.');
      return;
    }
    if (cleaned !== captchaCode) {
      setErrorMsg('Captcha did not match. A new code has been generated — please try again.');
      setCaptchaCode(generateCaptchaCode());
      setInputValue('');
      return;
    }
    setErrorMsg(null);
    onConfirmSubmit();
  };

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleVerifyAndSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Early Submission Captcha Verification"
        className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4 shadow-lg"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant pb-3">
          <span className="w-9 h-9 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-headline text-lg font-bold text-on-surface">
              Verify Captcha to Submit Exam
            </h2>
            <p className="font-body text-xs text-on-surface-variant mt-0.5">
              {examTitle}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 bg-surface border border-outline-variant rounded p-3 text-xs">
          <div>
            <p className="text-on-surface-variant">Questions Answered</p>
            <p className="font-mono font-semibold text-on-surface mt-0.5 tabular-nums">
              {answeredCount} / {totalQuestions}
            </p>
          </div>
          {secondsLeftLabel && (
            <div>
              <p className="text-on-surface-variant">Time Remaining</p>
              <p className="font-mono font-semibold text-on-surface mt-0.5 tabular-nums">
                {secondsLeftLabel}
              </p>
            </div>
          )}
        </div>

        <p className="font-body text-xs text-on-surface-variant leading-relaxed">
          Submitting before time expires requires captcha verification. Once submitted, your
          examination ends immediately and cannot be reopened.
        </p>

        <div className="flex flex-col gap-2">
          <span className="font-label text-xs font-medium text-on-surface">
            Security Captcha
          </span>
          <CaptchaCanvas code={captchaCode} onRefresh={regenerate} />
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">
            Enter Captcha Code
          </span>
          <input
            type="text"
            autoFocus
            maxLength={8}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value.toUpperCase())}
            placeholder="Type the 6 characters above"
            className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-mono text-sm tracking-widest uppercase text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
        </label>

        {errorMsg && (
          <div
            role="alert"
            className="px-3 py-2 rounded bg-error-container border border-error/30 text-on-error-container text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="px-4 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
          >
            Cancel &amp; Continue
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Submitting...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Confirm &amp; Submit</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
