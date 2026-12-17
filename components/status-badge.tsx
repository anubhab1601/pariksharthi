'use client';

import React from 'react';
import { CheckCircle2, AlertTriangle, Clock, FileEdit, Radio, WifiOff, Circle } from 'lucide-react';

type BadgeTone = 'success' | 'warning' | 'error' | 'secondary' | 'primary' | 'neutral';

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: 'bg-success-container text-on-success-container border-success/20',
  warning: 'bg-warning-container text-on-warning-container border-warning/20',
  error: 'bg-error-container text-on-error-container border-error/20',
  secondary: 'bg-secondary-container text-on-secondary-container border-secondary/20',
  primary: 'bg-primary-container text-on-primary-container border-primary/20',
  neutral: 'bg-surface-container text-on-surface-variant border-outline-variant',
};

export function StatusBadge({
  tone,
  label,
  icon = 'auto',
}: {
  tone: BadgeTone;
  label: string;
  icon?: 'auto' | 'none';
}) {
  const renderIcon = () => {
    if (icon === 'none') return null;
    switch (tone) {
      case 'success':
        return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
      case 'warning':
        return <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
      case 'error':
        return <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
      case 'secondary':
        return <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
      case 'primary':
        return <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
      default:
        return <FileEdit className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border font-label text-xs font-medium whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {renderIcon()}
      <span>{label}</span>
    </span>
  );
}

export function LiveIndicatorBadge({ label = 'Live Now' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-success/25 bg-success-container text-on-success-container font-label text-xs font-medium whitespace-nowrap shrink-0">
      <Circle className="w-2.5 h-2.5 fill-success text-success shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
