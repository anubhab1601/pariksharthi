'use client';

import React from 'react';

export type ProgressTone = 'primary' | 'success' | 'warning' | 'error';

const TONE_CLASS: Record<ProgressTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
};

export interface AnimatedProgressBarProps {
  value: number;
  max?: number;
  minVisiblePercent?: number;
  tone?: ProgressTone;
  heightClass?: string;
  trackClass?: string;
  label?: string;
  className?: string;
}

export function AnimatedProgressBar({
  value,
  max = 100,
  minVisiblePercent = 0,
  tone = 'primary',
  heightClass = 'h-2',
  trackClass = 'bg-surface-container',
  label = 'Progress',
  className = '',
}: AnimatedProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const rawPct = (value / safeMax) * 100;
  const clampedPct = Number.isFinite(rawPct)
    ? Math.min(100, Math.max(value > 0 ? minVisiblePercent : 0, rawPct))
    : 0;
  const roundedForAria = Math.round(Math.min(100, Math.max(0, rawPct || 0)));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={roundedForAria}
      className={`w-full ${heightClass} rounded-full ${trackClass} overflow-hidden ${className}`.trim()}
    >
      <div
        className={`h-full rounded-full progress-fill-animated ${TONE_CLASS[tone]}`}
        style={{ width: `${clampedPct}%` }}
      />
    </div>
  );
}
