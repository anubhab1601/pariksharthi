'use client';

import React from 'react';
import {
  Maximize2,
  ShieldCheck,
  ShieldAlert,
  EyeOff,
  Lock,
  AlertTriangle,
  CopyX,
} from 'lucide-react';
import { AntiCheatViolationType } from '@/lib/types';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FullscreenElement;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function requestExamFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FullscreenElement;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
      return true;
    }
    if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitExamFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDocument;
  try {
    if (doc.fullscreenElement && doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore fullscreen exit errors
  }
}

export function StudentWatermark({
  studentName,
  rollNo,
}: {
  studentName: string;
  rollNo: string;
}) {
  const candidate = resolveCandidateDisplay(studentName, rollNo);
  const label = candidate.regNo ? `${candidate.displayName} · ${candidate.regNo}` : candidate.displayName;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden z-10 flex flex-wrap items-center justify-around gap-x-12 gap-y-16 p-6 opacity-[0.06]"
    >
      {Array.from({ length: 12 }, (_, idx) => (
        <span
          key={idx}
          className="-rotate-24 font-mono text-xs sm:text-sm font-semibold tracking-wider text-on-surface whitespace-nowrap"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

interface FullscreenStartGateProps {
  examTitle: string;
  studentName: string;
  rollNo: string;
  requireFullscreen: boolean;
  detectOverlayBlur: boolean;
  blockCopySelection: boolean;
  autoSubmitOnMaxWarnings: boolean;
  maxWarnings: number;
  fullscreenSupported: boolean;
  fullscreenError?: string | null;
  onStart: () => void;
}

export function FullscreenStartGate({
  examTitle,
  studentName,
  rollNo,
  requireFullscreen,
  detectOverlayBlur,
  blockCopySelection,
  autoSubmitOnMaxWarnings,
  maxWarnings,
  fullscreenSupported,
  fullscreenError,
  onStart,
}: FullscreenStartGateProps) {
  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 shadow-sm flex flex-col gap-6">
        <div className="flex items-start gap-3.5">
          <span className="w-11 h-11 rounded-md bg-primary-container text-primary inline-flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <p className="font-label text-xs font-semibold uppercase tracking-wider text-primary">
              Protected Classroom Exam
            </p>
            <h1 className="font-headline text-xl font-bold text-on-surface mt-0.5 leading-snug">
              {examTitle}
            </h1>
            <p className="font-body text-xs text-on-surface-variant mt-1">
              Candidate: {resolveCandidateDisplay(studentName, rollNo).inlineLabel}
            </p>
          </div>
        </div>

        <div className="bg-surface-container-low border border-outline-variant rounded-md p-4 flex flex-col gap-3">
          <p className="font-label text-xs font-semibold text-on-surface">
            Active Examination Protections
          </p>
          <ul className="flex flex-col gap-2.5 text-xs text-on-surface-variant">
            {requireFullscreen && (
              <li className="flex items-start gap-2.5">
                <Maximize2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  <strong className="text-on-surface font-medium">Fullscreen Lock:</strong>{' '}
                  {fullscreenSupported
                    ? 'The examination runs in fullscreen mode. Exiting fullscreen hides the question and logs a warning.'
                    : 'Your browser limits native fullscreen; protected focus lock will stay active throughout the exam.'}
                </span>
              </li>
            )}
            {detectOverlayBlur && (
              <li className="flex items-start gap-2.5">
                <EyeOff className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  <strong className="text-on-surface font-medium">
                    Circle to Search &amp; Overlay Shield:
                  </strong>{' '}
                  Opening floating assistants, split-screen, or switching apps instantly hides
                  questions and alerts your invigilator.
                </span>
              </li>
            )}
            {blockCopySelection && (
              <li className="flex items-start gap-2.5">
                <CopyX className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  <strong className="text-on-surface font-medium">Copy &amp; Long-Press Lock:</strong>{' '}
                  Text selection, copy/paste, right-click, and search shortcuts are disabled.
                </span>
              </li>
            )}
            <li className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <span>
                <strong className="text-on-surface font-medium">Warning Limit:</strong>{' '}
                {autoSubmitOnMaxWarnings
                  ? `Exceeding ${maxWarnings} integrity warnings automatically locks and submits your exam.`
                  : `Up to ${maxWarnings} integrity warnings are flagged live to your teacher.`}
              </span>
            </li>
          </ul>
        </div>

        {fullscreenError && (
          <div className="p-3 rounded bg-warning-container text-on-warning-container text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{fullscreenError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onStart}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded bg-primary text-on-primary font-label text-sm font-semibold hover:opacity-95 transition-opacity"
        >
          <Maximize2 className="w-4 h-4" />
          <span>
            {requireFullscreen && fullscreenSupported
              ? 'Enter Fullscreen & Start Exam'
              : 'Start Protected Exam'}
          </span>
        </button>
      </div>
    </div>
  );
}

interface AntiCheatPrivacyShieldProps {
  reason: AntiCheatViolationType;
  violationsCount: number;
  maxWarnings: number;
  autoSubmitOnMaxWarnings: boolean;
  requireFullscreen: boolean;
  fullscreenSupported: boolean;
  onResume: () => void;
}

const SHIELD_COPY: Record<
  AntiCheatViolationType,
  { title: string; body: string }
> = {
  fullscreen_exit: {
    title: 'Fullscreen Mode Exited',
    body: 'Questions are hidden whenever fullscreen mode is exited. Return to fullscreen immediately to continue your examination.',
  },
  overlay_blur: {
    title: 'Screen Focus Lost / Overlay Detected',
    body: 'An overlay, Circle to Search gesture, or floating window took focus away from the exam. Question content has been hidden and your invigilator has been notified.',
  },
  tab_switch: {
    title: 'Tab or App Switch Detected',
    body: 'You navigated away from the examination screen. This event has been logged to the faculty monitoring board.',
  },
  split_screen: {
    title: 'Split-Screen or Window Resize Detected',
    body: 'Multi-window or split-screen mode is not permitted during an examination. Restore the full window size to continue.',
  },
  copy_attempt: {
    title: 'Restricted Action Blocked',
    body: 'Copying or inspecting question content is disabled during this examination.',
  },
};

export function AntiCheatPrivacyShield({
  reason,
  violationsCount,
  maxWarnings,
  autoSubmitOnMaxWarnings,
  requireFullscreen,
  fullscreenSupported,
  onResume,
}: AntiCheatPrivacyShieldProps) {
  const copy = SHIELD_COPY[reason] ?? SHIELD_COPY.overlay_blur;
  const remaining = Math.max(0, maxWarnings - violationsCount);
  const progressPct = Math.min(100, Math.round((violationsCount / Math.max(1, maxWarnings)) * 100));

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Examination Integrity Shield"
      className="fixed inset-0 z-50 bg-surface flex items-center justify-center p-4 sm:p-6 select-none"
    >
      <div className="max-w-md w-full bg-surface-container-lowest border-2 border-error/40 rounded-md p-6 sm:p-7 shadow-lg flex flex-col gap-5 text-center">
        <div className="w-12 h-12 rounded-full bg-error-container text-on-error-container inline-flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <div className="flex flex-col gap-2">
          <p className="font-label text-xs font-semibold uppercase tracking-wider text-error">
            Examination Shield Active
          </p>
          <h2 className="font-headline text-xl font-bold text-on-surface">
            {copy.title}
          </h2>
          <p className="font-body text-sm text-on-surface-variant leading-relaxed">
            {copy.body}
          </p>
        </div>

        <div className="bg-surface-container-low border border-outline-variant rounded-md p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-on-surface-variant">Integrity Warnings</span>
            <span className="font-mono font-semibold text-error tabular-nums">
              {violationsCount} / {maxWarnings}
            </span>
          </div>
          <AnimatedProgressBar
            value={progressPct}
            tone="error"
            heightClass="h-2"
            label="Integrity warnings progress"
          />
          <p className="text-xs text-on-surface-variant">
            {autoSubmitOnMaxWarnings
              ? remaining <= 1
                ? 'Final warning: 1 more violation will automatically submit your examination.'
                : `${remaining} warning${remaining === 1 ? '' : 's'} remaining before automatic submission.`
              : 'All integrity alerts are visible live on your teacher’s monitoring board.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onResume}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded bg-primary text-on-primary font-label text-sm font-semibold hover:opacity-95 transition-opacity"
        >
          <Maximize2 className="w-4 h-4" />
          <span>
            {requireFullscreen && fullscreenSupported
              ? 'Re-Enter Fullscreen & Resume'
              : 'Return to Examination'}
          </span>
        </button>
      </div>
    </div>
  );
}
