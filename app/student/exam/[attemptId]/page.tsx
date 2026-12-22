'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  GraduationCap,
  Clock,
  CloudCheck,
  AlertTriangle,
  ArrowRight,
  Lock,
  WifiOff,
  Loader2,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Maximize2,
  MessageSquareWarning,
} from 'lucide-react';
import { AntiCheatViolationType, PublicStudentAttempt } from '@/lib/types';
import { formatSecondsCompact } from '@/lib/timing';
import { ExamCaptchaModal } from '@/components/exam-captcha-modal';
import {
  AntiCheatPrivacyShield,
  FullscreenStartGate,
  StudentWatermark,
  exitExamFullscreen,
  isCurrentlyFullscreen,
  isFullscreenSupported,
  requestExamFullscreen,
} from '@/components/exam-anti-cheat';
import { safeFetchJson } from '@/lib/safe-fetch';
import { AnimatedProgressBar } from '@/components/animated-progress-bar';
import {
  computeClockOffsetMs,
  computeQuestionSecondsLeft,
  computeSynchronizedSecondsLeft,
} from '@/lib/countdown-sync';
import { resolveCandidateDisplay } from '@/lib/candidate-label';

type SaveStatus = 'saved' | 'saving' | 'interrupted' | 'reconnecting';

export default function StrictStudentExamPage() {
  const params = useParams<{ attemptId: string }>();
  const router = useRouter();
  const attemptId = params.attemptId;

  const [attempt, setAttempt] = useState<PublicStudentAttempt | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [questionSecondsLeft, setQuestionSecondsLeft] = useState<number>(0);
  const [examSecondsLeft, setExamSecondsLeft] = useState<number>(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [confirmSkipOpen, setConfirmSkipOpen] = useState<boolean>(false);
  const [earlySubmitModalOpen, setEarlySubmitModalOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [advancing, setAdvancing] = useState<boolean>(false);
  const [leavingLobby, setLeavingLobby] = useState<boolean>(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  // Anti-cheat UI state
  const [examStarted, setExamStarted] = useState<boolean>(false);
  const [fullscreenSupported, setFullscreenSupported] = useState<boolean>(true);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);
  const [privacyShieldReason, setPrivacyShieldReason] =
    useState<AntiCheatViolationType | null>(null);
  const [dismissedWarningMsg, setDismissedWarningMsg] = useState<string | null>(null);

  const examDeadlineRef = useRef<number>(0);
  const questionDeadlineRef = useRef<number>(0);
  const serverClockOffsetRef = useRef<number>(0);
  const fallbackExamMinutesRef = useRef<number>(30);
  const fallbackQuestionSecondsRef = useRef<number>(60);
  const autoSubmitTriggeredRef = useRef<boolean>(false);
  const lastViolationAtRef = useRef<number>(0);
  const baselineSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const attemptRef = useRef<PublicStudentAttempt | null>(null);
  const selectedIndicesRef = useRef<number[]>([]);
  const earlySubmitOpenRef = useRef<boolean>(false);
  const actionSeqRef = useRef<number>(0);
  const advancingRef = useRef<boolean>(false);
  const fullscreenReportedRef = useRef<boolean>(false);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  useEffect(() => {
    selectedIndicesRef.current = selectedIndices;
  }, [selectedIndices]);

  useEffect(() => {
    earlySubmitOpenRef.current = earlySubmitModalOpen;
  }, [earlySubmitModalOpen]);

  const syncFromServerAttempt = useCallback(
    (nextAttempt: PublicStudentAttempt, preserveSelection = false) => {
      if (nextAttempt.status === 'submitted') {
        void exitExamFullscreen();
        router.replace(`/student/submission/${nextAttempt.id}`);
        return;
      }
      const nowMs = Date.now();
      const offsetMs = computeClockOffsetMs(nextAttempt.serverNow, nowMs);
      serverClockOffsetRef.current = offsetMs;
      examDeadlineRef.current = nextAttempt.examDeadline;
      questionDeadlineRef.current = nextAttempt.questionDeadline;
      fallbackExamMinutesRef.current = Math.max(
        1,
        Math.round((nextAttempt.examSecondsLeft || 60) / 60)
      );
      fallbackQuestionSecondsRef.current = nextAttempt.currentQuestion?.timeLimitSeconds ?? 60;

      const syncedExamSeconds =
        nextAttempt.status === 'in_progress' && nextAttempt.examDeadline > 0
          ? computeSynchronizedSecondsLeft({
              durationEndAt: nextAttempt.examDeadline,
              clockOffsetMs: offsetMs,
              fallbackDurationMinutes: fallbackExamMinutesRef.current,
              status: nextAttempt.status,
              clientNow: nowMs,
            })
          : nextAttempt.examSecondsLeft;

      const syncedQuestionSeconds =
        nextAttempt.status === 'in_progress' && nextAttempt.questionDeadline > 0
          ? computeQuestionSecondsLeft({
              questionDeadline: nextAttempt.questionDeadline,
              clockOffsetMs: offsetMs,
              fallbackSeconds: fallbackQuestionSecondsRef.current,
              status: nextAttempt.status,
              clientNow: nowMs,
            })
          : nextAttempt.questionSecondsLeft;

      setAttempt(nextAttempt);
      if (!preserveSelection) {
        setSelectedIndices(nextAttempt.currentSelectedIndices ?? []);
      }
      setQuestionSecondsLeft(syncedQuestionSeconds);
      setExamSecondsLeft(syncedExamSeconds);
    },
    [router]
  );

  // Initial load + reload recovery
  useEffect(() => {
    let active = true;
    const loadAttempt = async () => {
      try {
        const result = await safeFetchJson<{ attempt?: PublicStudentAttempt; error?: string }>(
          `/api/attempts/${attemptId}`,
          { cache: 'no-store' }
        );
        if (!active) return;
        if (!result.ok || !result.data?.attempt) {
          setLoadError(result.error || 'Unable to load examination attempt.');
          return;
        }
        setFullscreenSupported(isFullscreenSupported());
        syncFromServerAttempt(result.data.attempt);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadAttempt();
    return () => {
      active = false;
    };
  }, [attemptId, syncFromServerAttempt]);

  // Waiting Room poller: poll every 2s (+ immediate wake-up on focus/visibility/online) so students unlock promptly on Start Live
  useEffect(() => {
    if (attempt?.status !== 'waiting') return;
    let inFlight = false;
    const checkWaitingStatus = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
          `/api/attempts/${attemptId}`,
          { cache: 'no-store' }
        );
        if (result.ok && result.data?.attempt) {
          const incoming = result.data.attempt;
          if (incoming.status !== 'waiting') {
            syncFromServerAttempt(incoming);
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const poll = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void checkWaitingStatus();
    }, 2000);
    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        void checkWaitingStatus();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [attempt?.status, attemptId, syncFromServerAttempt]);

  // Background heartbeat & shared-timer sync every 4s while live
  useEffect(() => {
    if (!examStarted || attempt?.status !== 'in_progress') return;
    const poll = window.setInterval(async () => {
      if (advancingRef.current || document.visibilityState === 'hidden') return;
      const result = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
        `/api/attempts/${attemptId}`,
        { cache: 'no-store' }
      );
      if (result.ok && result.data?.attempt) {
        const incoming = result.data.attempt;
        if (incoming.status === 'submitted') {
          void exitExamFullscreen();
          router.replace(`/student/submission/${incoming.id}`);
          return;
        }
        if (incoming.status === 'waiting' && incoming.sessionStatus === 'Waiting for Students') {
          setExamStarted(false);
          syncFromServerAttempt(incoming);
          return;
        }
        // Keep student's countdown tightly synchronized with shared server end time
        const nowMs = Date.now();
        const offsetMs = computeClockOffsetMs(incoming.serverNow, nowMs);
        serverClockOffsetRef.current = offsetMs;
        examDeadlineRef.current = incoming.examDeadline;
        if (incoming.examDeadline > 0) {
          setExamSecondsLeft(
            computeSynchronizedSecondsLeft({
              durationEndAt: incoming.examDeadline,
              clockOffsetMs: offsetMs,
              fallbackDurationMinutes: fallbackExamMinutesRef.current,
              status: incoming.status,
              clientNow: nowMs,
            })
          );
        } else {
          setExamSecondsLeft(incoming.examSecondsLeft);
        }
        setAttempt((prev) =>
          prev
            ? {
                ...prev,
                violationsCount: incoming.violationsCount,
                lastTeacherWarning: incoming.lastTeacherWarning,
                maxTabWarnings: incoming.maxTabWarnings,
                examDeadline: incoming.examDeadline,
                serverNow: incoming.serverNow,
              }
            : incoming
        );
      }
    }, 15000);
    return () => window.clearInterval(poll);
  }, [attempt?.status, attemptId, examStarted, router, syncFromServerAttempt]);

  const sendAnswerAction = useCallback(
    async (
      action: 'save' | 'next' | 'timeout' | 'tab_warning' | 'violation',
      indicesToSend: number[],
      questionId?: string,
      violationType?: AntiCheatViolationType,
      violationDetail?: string
    ) => {
      // Never let a background 'save' compete with an active question advance
      if (action === 'save' && advancingRef.current) return;

      const isAdvance = action === 'next' || action === 'timeout';
      if (isAdvance) {
        if (advancingRef.current) return;
        advancingRef.current = true;
        setAdvancing(true);
      }

      const seq = ++actionSeqRef.current;
      setSaveStatus(navigator.onLine ? 'saving' : 'interrupted');

      try {
        const result = await safeFetchJson<{ attempt?: PublicStudentAttempt; error?: string }>(
          `/api/attempts/${attemptId}/answer`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              questionId,
              selectedDisplayIndices: indicesToSend,
              action,
              violationType,
              violationDetail,
            }),
          }
        );

        const incomingAttempt = result.data?.attempt;

        // Ignore stale 'save' responses that resolved after a newer action
        if (action === 'save' && seq !== actionSeqRef.current) {
          return;
        }

        if (incomingAttempt) {
          if (action === 'save') {
            // Only sync answered state on 'save'; never regress the active question
            const currentIdx = attemptRef.current?.currentQuestionIndex ?? 0;
            if (incomingAttempt.status === 'submitted') {
              syncFromServerAttempt(incomingAttempt);
            } else if (incomingAttempt.currentQuestionIndex >= currentIdx) {
              setAttempt((prev) =>
                prev
                  ? {
                      ...prev,
                      answeredQuestionIndices: incomingAttempt.answeredQuestionIndices,
                      violationsCount: incomingAttempt.violationsCount,
                    }
                  : incomingAttempt
              );
            }
          } else {
            syncFromServerAttempt(
              incomingAttempt,
              action === 'violation' || action === 'tab_warning'
            );
          }
        }

        if (!result.ok) {
          if (isAdvance && !incomingAttempt) {
            // Attempt automatic recovery from authoritative server state before showing any error
            const recovery = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
              `/api/attempts/${attemptId}`,
              { cache: 'no-store' }
            );
            if (recovery.ok && recovery.data?.attempt) {
              syncFromServerAttempt(recovery.data.attempt);
              setSaveStatus('saved');
              return;
            }
            setLockNotice(result.error || 'Could not advance to the next question. Please retry.');
            window.setTimeout(() => setLockNotice(null), 3500);
            setSaveStatus('interrupted');
            return;
          }
          if (result.status === 403 && result.error && action !== 'save' && !incomingAttempt) {
            setLockNotice(result.error);
            window.setTimeout(() => setLockNotice(null), 3000);
          }
        }

        setSaveStatus('saved');
      } finally {
        if (isAdvance) {
          advancingRef.current = false;
          setAdvancing(false);
        }
      }
    },
    [attemptId, syncFromServerAttempt]
  );

  const reportAntiCheatViolation = useCallback(
    (type: AntiCheatViolationType, detail?: string, showShield = true) => {
      const currentAttempt = attemptRef.current;
      if (!currentAttempt || currentAttempt.status === 'submitted') return;

      if (showShield) {
        setPrivacyShieldReason(type);
      }

      const now = Date.now();
      if (type !== 'copy_attempt' && now - lastViolationAtRef.current < 1800) {
        return;
      }
      if (type !== 'copy_attempt') {
        lastViolationAtRef.current = now;
      }

      void sendAnswerAction(
        'violation',
        selectedIndicesRef.current,
        currentAttempt.currentQuestion?.id,
        type,
        detail
      );
    },
    [sendAnswerAction]
  );

  const handleFinalSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setSaveStatus('saving');
    try {
      const currentQuestionId = attemptRef.current?.currentQuestion?.id;
      const result = await safeFetchJson<{ attempt?: PublicStudentAttempt; error?: string }>(
        `/api/attempts/${attemptId}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: currentQuestionId,
            selectedDisplayIndices: selectedIndicesRef.current,
          }),
        }
      );
      if (result.ok && result.data?.attempt) {
        await exitExamFullscreen();
        router.replace(`/student/submission/${result.data.attempt.id}`);
        return;
      }
      // Check if attempt was already auto-submitted on server (e.g. timer expired)
      const fallback = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
        `/api/attempts/${attemptId}`,
        { cache: 'no-store' }
      );
      if (fallback.ok && fallback.data?.attempt?.status === 'submitted') {
        await exitExamFullscreen();
        router.replace(`/student/submission/${fallback.data.attempt.id}`);
        return;
      }
      setSaveStatus('interrupted');
      setLockNotice(result.error || 'Submission failed. Please try again.');
      window.setTimeout(() => setLockNotice(null), 3500);
    } finally {
      setSubmitting(false);
    }
  }, [attemptId, router, submitting]);

  const reportEnteredFullscreen = useCallback(() => {
    if (fullscreenReportedRef.current) return;
    fullscreenReportedRef.current = true;
    void safeFetchJson<{ attempt?: PublicStudentAttempt }>(`/api/attempts/${attemptId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ enteredFullscreen: true }),
    });
  }, [attemptId]);

  const handleStartProtectedExam = async () => {
    setFullscreenError(null);
    const wantsFullscreen = attempt?.requireFullscreen !== false;
    if (wantsFullscreen && fullscreenSupported) {
      const entered = await requestExamFullscreen();
      if (!entered && !isCurrentlyFullscreen()) {
        setFullscreenError(
          'Your browser blocked fullscreen entry. Tap the button again or allow fullscreen to continue.'
        );
        if (window.self !== window.top) {
          baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
          setExamStarted(true);
          reportEnteredFullscreen();
        }
        return;
      }
    }
    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    setExamStarted(true);
    setPrivacyShieldReason(null);
    reportEnteredFullscreen();
  };

  const handleResumeFromShield = async () => {
    const wantsFullscreen = attempt?.requireFullscreen !== false;
    if (wantsFullscreen && fullscreenSupported && !isCurrentlyFullscreen()) {
      await requestExamFullscreen();
    }
    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    setPrivacyShieldReason(null);
  };

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;

    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const nextExam = computeSynchronizedSecondsLeft({
        durationEndAt: examDeadlineRef.current || null,
        clockOffsetMs: serverClockOffsetRef.current,
        fallbackDurationMinutes: fallbackExamMinutesRef.current,
        status: attempt.status,
        clientNow: nowMs,
      });
      const nextQuestion = computeQuestionSecondsLeft({
        questionDeadline: questionDeadlineRef.current,
        clockOffsetMs: serverClockOffsetRef.current,
        fallbackSeconds: fallbackQuestionSecondsRef.current,
        status: attempt.status,
        clientNow: nowMs,
      });

      setExamSecondsLeft((prev) => (prev === nextExam ? prev : nextExam));
      setQuestionSecondsLeft((prev) => (prev === nextQuestion ? prev : nextQuestion));

      if (nextExam <= 0) {
        if (!autoSubmitTriggeredRef.current) {
          autoSubmitTriggeredRef.current = true;
          setEarlySubmitModalOpen(false);
          void handleFinalSubmit();
        }
        return;
      }

      if (
        examStarted &&
        nextQuestion <= 0 &&
        attempt.autoAdvanceOnQuestionTimeout &&
        attempt.currentQuestion
      ) {
        void sendAnswerAction('timeout', selectedIndicesRef.current, attempt.currentQuestion.id);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [attempt, examStarted, handleFinalSubmit, sendAnswerAction]);

  useEffect(() => {
    const onOffline = () => setSaveStatus('interrupted');
    const onOnline = async () => {
      setSaveStatus('reconnecting');
      const result = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
        `/api/attempts/${attemptId}`,
        { cache: 'no-store' }
      );
      if (result.ok && result.data?.attempt) {
        syncFromServerAttempt(result.data.attempt);
        setSaveStatus('saved');
      } else {
        setSaveStatus('interrupted');
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [attemptId, syncFromServerAttempt]);

  const requireFullscreenFlag = attempt?.requireFullscreen ?? true;
  const detectOverlayBlurFlag = attempt?.detectOverlayBlur ?? true;
  const blockCopySelectionFlag = attempt?.blockCopySelection ?? true;

  useEffect(() => {
    if (!examStarted) return;

    const onFullscreenChange = () => {
      if (requireFullscreenFlag && fullscreenSupported && !isCurrentlyFullscreen()) {
        reportAntiCheatViolation(
          'fullscreen_exit',
          'Student exited mandatory fullscreen mode during active examination.'
        );
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        reportAntiCheatViolation(
          'tab_switch',
          'Browser tab or application moved to background.'
        );
      }
    };

    const onWindowBlur = () => {
      if (!detectOverlayBlurFlag) return;
      if (document.hidden) return;
      reportAntiCheatViolation(
        'overlay_blur',
        'Screen focus lost while visible (floating assistant, Circle to Search, or overlay detected).'
      );
    };

    const onResize = () => {
      if (!detectOverlayBlurFlag || earlySubmitOpenRef.current) return;
      const base = baselineSizeRef.current;
      if (base.w <= 0 || base.h <= 0) return;
      const widthDrop = (base.w - window.innerWidth) / base.w;
      const heightDrop = (base.h - window.innerHeight) / base.h;
      if (widthDrop > 0.28 || heightDrop > 0.38) {
        reportAntiCheatViolation(
          'split_screen',
          `Viewport shrank abruptly (${window.innerWidth}x${window.innerHeight}), indicating split-screen or floating window.`
        );
      }
    };

    const showCopyNotice = () => {
      setLockNotice('Copy, text selection, long-press, and shortcuts are disabled during this exam.');
      window.setTimeout(() => setLockNotice(null), 2600);
    };

    const onCopyBlock = (e: Event) => {
      if (!blockCopySelectionFlag || earlySubmitOpenRef.current) return;
      e.preventDefault();
      showCopyNotice();
      reportAntiCheatViolation('copy_attempt', 'Blocked copy/cut/context action.', false);
    };

    const onSelectBlock = (e: Event) => {
      if (!blockCopySelectionFlag || earlySubmitOpenRef.current) return;
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!blockCopySelectionFlag || earlySubmitOpenRef.current) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const isDevTools =
        e.key === 'F12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(key));
      const isBlockedShortcut =
        e.key === 'PrintScreen' || (mod && ['c', 'v', 'x', 'u', 'p', 's', 'a'].includes(key));

      if (isDevTools || isBlockedShortcut) {
        e.preventDefault();
        showCopyNotice();
        reportAntiCheatViolation(
          'copy_attempt',
          `Blocked restricted keyboard shortcut (${e.key}).`,
          false
        );
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('resize', onResize);
    document.addEventListener('copy', onCopyBlock);
    document.addEventListener('cut', onCopyBlock);
    document.addEventListener('paste', onCopyBlock);
    document.addEventListener('contextmenu', onCopyBlock);
    document.addEventListener('selectstart', onSelectBlock);
    document.addEventListener('dragstart', onSelectBlock);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('copy', onCopyBlock);
      document.removeEventListener('cut', onCopyBlock);
      document.removeEventListener('paste', onCopyBlock);
      document.removeEventListener('contextmenu', onCopyBlock);
      document.removeEventListener('selectstart', onSelectBlock);
      document.removeEventListener('dragstart', onSelectBlock);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    examStarted,
    requireFullscreenFlag,
    detectOverlayBlurFlag,
    blockCopySelectionFlag,
    fullscreenSupported,
    reportAntiCheatViolation,
  ]);

  const handleOptionToggle = (optIndex: number) => {
    if (!attempt?.currentQuestion || submitting || advancing || privacyShieldReason) return;
    const isMulti = attempt.currentQuestion.type === 'Multiple Select';
    const nextSelection = isMulti
      ? selectedIndices.includes(optIndex)
        ? selectedIndices.filter((i) => i !== optIndex)
        : [...selectedIndices, optIndex]
      : [optIndex];

    selectedIndicesRef.current = nextSelection;
    setSelectedIndices(nextSelection);
    setConfirmSkipOpen(false);
    void sendAnswerAction('save', nextSelection, attempt.currentQuestion.id);
  };

  const openEarlySubmitWithCaptcha = () => {
    if (!attempt?.currentQuestion || submitting || advancing) return;
    if (selectedIndicesRef.current.length > 0) {
      void sendAnswerAction('save', selectedIndicesRef.current, attempt.currentQuestion.id);
    }
    setConfirmSkipOpen(false);
    setEarlySubmitModalOpen(true);
  };

  const handleAdvanceClick = () => {
    if (!attempt?.currentQuestion || submitting || advancing) return;
    const activeSelection = selectedIndicesRef.current;
    const isLast = attempt.currentQuestionIndex >= attempt.totalQuestions - 1;
    if (isLast) {
      if (examSecondsLeft <= 0) {
        void handleFinalSubmit();
      } else {
        openEarlySubmitWithCaptcha();
      }
      return;
    }
    if (activeSelection.length === 0) {
      setConfirmSkipOpen(true);
      return;
    }
    setConfirmSkipOpen(false);
    void sendAnswerAction('next', activeSelection, attempt.currentQuestion.id);
  };

  const confirmSkipAndAdvance = () => {
    setConfirmSkipOpen(false);
    if (!attempt?.currentQuestion || advancing) return;
    const isLast = attempt.currentQuestionIndex >= attempt.totalQuestions - 1;
    if (isLast && examSecondsLeft > 0) {
      setEarlySubmitModalOpen(true);
      return;
    }
    void sendAnswerAction('next', selectedIndicesRef.current, attempt.currentQuestion.id);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
          <p className="font-body text-sm text-on-surface-variant">
            Restoring classroom examination session...
          </p>
        </div>
      </div>
    );
  }

  if (attempt && attempt.status === 'waiting') {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-md p-7 sm:p-8 flex flex-col items-center text-center gap-5">
          <div className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
            <Clock className="w-6 h-6" aria-hidden="true" />
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded bg-warning-container text-on-warning-container font-label text-xs font-semibold">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Classroom Waiting Room</span>
            </span>
            <h1 className="font-headline text-2xl font-bold text-on-surface mt-2">
              {attempt.examTitle}
            </h1>
            <p className="font-body text-xs text-on-surface-variant">
              {attempt.subjectCode} ·{' '}
              {resolveCandidateDisplay(attempt.studentName, attempt.rollNo).formatted}
            </p>
          </div>

          <div className="w-full p-4 rounded-md bg-surface border border-outline-variant flex flex-col gap-2">
            <p className="font-label text-xs font-semibold text-on-surface">
              Waiting for faculty to click Start Live
            </p>
            <p className="font-body text-xs text-on-surface-variant leading-relaxed">
              You have joined the classroom session successfully. Questions remain locked and your timer will not start until your faculty launches the live examination for everyone.
            </p>
          </div>

          <div className="w-full grid grid-cols-2 gap-3 text-left">
            <div className="p-3.5 rounded border border-outline-variant bg-surface">
              <p className="font-label text-[11px] text-on-surface-variant">Total Duration</p>
              <p className="font-mono text-base font-bold text-on-surface tabular-nums mt-0.5">
                {formatSecondsCompact(attempt.examSecondsLeft)}
              </p>
              <p className="font-body text-[11px] text-on-surface-variant mt-0.5">
                Paused until Start Live
              </p>
            </div>
            <div className="p-3.5 rounded border border-outline-variant bg-surface">
              <p className="font-label text-[11px] text-on-surface-variant">Questions</p>
              <p className="font-mono text-base font-bold text-on-surface tabular-nums mt-0.5">
                {attempt.totalQuestions} Questions
              </p>
              <p className="font-body text-[11px] text-on-surface-variant mt-0.5">
                Same end time for all students
              </p>
            </div>
          </div>

          <p className="font-body text-xs text-on-surface-variant">
            Keep this page open — your exam will unlock automatically the moment faculty starts the session.
          </p>

          {lobbyError && (
            <p role="alert" className="text-xs font-medium text-error">
              {lobbyError}
            </p>
          )}

          <button
            type="button"
            disabled={leavingLobby}
            onClick={async () => {
              if (leavingLobby) return;
              setLeavingLobby(true);
              setLobbyError(null);
              const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
                `/api/attempts/${attemptId}`,
                { method: 'DELETE' }
              );
              if (res.ok || res.status === 404) {
                router.replace('/student');
                return;
              }
              if (res.status === 409) {
                const latest = await safeFetchJson<{ attempt?: PublicStudentAttempt }>(
                  `/api/attempts/${attemptId}`,
                  { cache: 'no-store' }
                );
                if (latest.ok && latest.data?.attempt) {
                  syncFromServerAttempt(latest.data.attempt);
                }
                setLobbyError('Exam has just started — you cannot leave the lobby now.');
                setLeavingLobby(false);
                return;
              }
              setLobbyError(res.error || 'Unable to leave the lobby. Please try again.');
              setLeavingLobby(false);
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest hover:border-error hover:text-error font-label text-xs font-semibold text-on-surface transition-colors disabled:opacity-60"
          >
            {leavingLobby ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Leaving lobby...</span>
              </>
            ) : (
              <span>Leave Lobby &amp; Return to Dashboard</span>
            )}
          </button>
        </div>
      </div>
    );
  }

  if (loadError || !attempt || !attempt.currentQuestion) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 text-center flex flex-col gap-4">
          <AlertTriangle className="w-8 h-8 text-error mx-auto" />
          <h1 className="font-headline text-xl font-bold text-on-surface">
            Examination Session Unavailable
          </h1>
          <p className="font-body text-sm text-on-surface-variant">
            {loadError ?? 'This examination attempt is no longer active.'}
          </p>
          <Link
            href="/student/scan"
            className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium"
          >
            Return to Classroom QR Scanner
          </Link>
        </div>
      </div>
    );
  }

  if (!examStarted) {
    const candidate = resolveCandidateDisplay(attempt.studentName, attempt.rollNo);
    return (
      <FullscreenStartGate
        examTitle={attempt.examTitle}
        studentName={candidate.displayName}
        rollNo={candidate.regNo}
        requireFullscreen={attempt.requireFullscreen}
        detectOverlayBlur={attempt.detectOverlayBlur}
        blockCopySelection={attempt.blockCopySelection}
        autoSubmitOnMaxWarnings={attempt.autoSubmitOnMaxWarnings}
        maxWarnings={attempt.maxTabWarnings}
        fullscreenSupported={fullscreenSupported}
        fullscreenError={fullscreenError}
        onStart={handleStartProtectedExam}
      />
    );
  }

  const currentQ = attempt.currentQuestion;
  const isLastQuestion = attempt.currentQuestionIndex >= attempt.totalQuestions - 1;
  const qUrgent = questionSecondsLeft <= 10;
  const maxWarnings = attempt.maxTabWarnings || 3;
  const showTeacherWarning =
    attempt.lastTeacherWarning && attempt.lastTeacherWarning !== dismissedWarningMsg;

  return (
    <div
      className={`min-h-screen flex flex-col bg-surface text-on-surface ${
        attempt.blockCopySelection ? 'select-none' : ''
      }`}
      style={
        attempt.blockCopySelection
          ? ({ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' } as React.CSSProperties)
          : undefined
      }
    >
      {privacyShieldReason && (
        <AntiCheatPrivacyShield
          reason={privacyShieldReason}
          violationsCount={attempt.violationsCount}
          maxWarnings={maxWarnings}
          autoSubmitOnMaxWarnings={attempt.autoSubmitOnMaxWarnings}
          requireFullscreen={attempt.requireFullscreen}
          fullscreenSupported={fullscreenSupported}
          onResume={handleResumeFromShield}
        />
      )}

      <header className="sticky top-0 z-30 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-title text-sm font-semibold text-on-surface truncate">
                {attempt.examTitle}
              </p>
              <p className="font-body text-xs text-on-surface-variant truncate">
                {resolveCandidateDisplay(attempt.studentName, attempt.rollNo).inlineLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold tabular-nums ${
                attempt.violationsCount >= maxWarnings - 1 && attempt.violationsCount > 0
                  ? 'bg-error-container text-on-error-container'
                  : attempt.violationsCount > 0
                  ? 'bg-warning-container text-on-warning-container'
                  : 'bg-surface-container-low text-on-surface-variant border border-outline-variant'
              }`}
              title="Integrity warnings recorded"
            >
              {attempt.violationsCount > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-primary" />
              )}
              <span>
                Warnings: {attempt.violationsCount}/{maxWarnings}
              </span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium ${
                saveStatus === 'interrupted'
                  ? 'bg-error-container text-on-error-container'
                  : saveStatus === 'saving' || saveStatus === 'reconnecting'
                  ? 'bg-warning-container text-on-warning-container'
                  : 'bg-success-container text-on-success-container'
              }`}
            >
              {saveStatus === 'interrupted' ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CloudCheck className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {saveStatus === 'saving'
                  ? 'Saving...'
                  : saveStatus === 'interrupted'
                  ? 'Connection interrupted'
                  : saveStatus === 'reconnecting'
                  ? 'Reconnecting...'
                  : 'Saved'}
              </span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-mono text-xs font-semibold tabular-nums ${
                qUrgent
                  ? 'bg-error-container border-error/40 text-on-error-container'
                  : 'bg-primary-container/40 border-primary/30 text-primary'
              }`}
              title="Time remaining for current question"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Q: {formatSecondsCompact(questionSecondsLeft)}</span>
            </div>

            <div
              data-testid="student-time-remaining"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-low border border-outline-variant font-mono text-xs font-medium text-on-surface tabular-nums"
              title="Overall remaining examination time"
            >
              <span>Total: {formatSecondsCompact(examSecondsLeft)}</span>
            </div>

            {attempt.requireFullscreen && fullscreenSupported && !isCurrentlyFullscreen() && (
              <button
                type="button"
                onClick={() => void requestExamFullscreen()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary text-xs font-medium"
                title="Re-enter Fullscreen"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Fullscreen</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {showTeacherWarning && (
        <div className="bg-error-container border-b border-error/30 px-4 py-2.5">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3 text-xs text-on-error-container">
            <span className="flex items-center gap-2 font-medium">
              <MessageSquareWarning className="w-4 h-4 shrink-0" />
              <span>
                <strong>Invigilator Notice:</strong> {attempt.lastTeacherWarning}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setDismissedWarningMsg(attempt.lastTeacherWarning ?? null)}
              className="underline font-semibold shrink-0"
            >
              Acknowledge
            </button>
          </div>
        </div>
      )}

      {lockNotice && (
        <div className="bg-warning-container border-b border-warning/30 px-4 py-2">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3 text-xs text-on-warning-container">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {lockNotice}
            </span>
          </div>
        </div>
      )}

      <div className="max-w-4xl w-full mx-auto px-4 sm:px-6 pt-5">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md px-4 py-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-on-surface-variant">
              <Lock className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>
                Strict One-Way Protected Mode: Completed questions are locked automatically.
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {Array.from({ length: attempt.totalQuestions }, (_, idx) => {
                const isLocked = attempt.lockedQuestionIndices.includes(idx);
                const isCurrent = idx === attempt.currentQuestionIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (isLocked) {
                        setLockNotice(
                          `Question ${idx + 1} is locked and cannot be reopened.`
                        );
                        window.setTimeout(() => setLockNotice(null), 2500);
                      }
                    }}
                    aria-label={`Question ${idx + 1} ${isLocked ? 'locked' : isCurrent ? 'current' : 'upcoming'}`}
                    className={`w-7 h-7 rounded font-mono text-xs font-semibold tabular-nums transition-colors ${
                      isCurrent
                        ? 'bg-primary text-on-primary ring-2 ring-primary/30'
                        : isLocked
                        ? 'bg-surface-container text-on-surface-variant opacity-70 cursor-not-allowed'
                        : 'bg-surface border border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 pt-2 border-t border-outline-variant">
            <div className="flex items-center justify-between text-xs">
              <span className="font-label font-medium text-on-surface-variant">
                Exam Completion Progress
              </span>
              <span className="font-mono font-semibold text-primary tabular-nums">
                {attempt.currentQuestionIndex + 1} / {attempt.totalQuestions} (
                {Math.round(((attempt.currentQuestionIndex + 1) / Math.max(1, attempt.totalQuestions)) * 100)}
                %)
              </span>
            </div>
            <AnimatedProgressBar
              value={attempt.currentQuestionIndex + 1}
              max={Math.max(1, attempt.totalQuestions)}
              minVisiblePercent={6}
              tone="primary"
              heightClass="h-2"
              label="Exam completion progress"
            />
          </div>
        </div>
      </div>

      <main
        className={`flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5 ${
          privacyShieldReason ? 'blur-xl opacity-0 pointer-events-none' : ''
        }`}
      >
        <section
          aria-label="Active Examination Question"
          className="relative overflow-hidden bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6"
        >
          {attempt.showStudentWatermark && (
            <StudentWatermark
              studentName={resolveCandidateDisplay(attempt.studentName, attempt.rollNo).displayName}
              rollNo={resolveCandidateDisplay(attempt.studentName, attempt.rollNo).regNo}
            />
          )}

          <div className="relative z-20 flex flex-col gap-3 pb-4 border-b border-outline-variant">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="font-headline text-xl font-semibold text-on-surface tabular-nums">
                  Question {attempt.currentQuestionIndex + 1} of {attempt.totalQuestions}
                </span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label text-xs font-medium">
                  {currentQ.type}
                </span>
              </div>
              <span className="font-label text-xs text-on-surface-variant tabular-nums">
                {currentQ.marks} Marks ·{' '}
                {attempt.negativeMarking
                  ? `-${attempt.negativeMarksValue} negative marking`
                  : 'No negative marking'}
              </span>
            </div>
            <AnimatedProgressBar
              value={questionSecondsLeft}
              max={Math.max(1, currentQ.timeLimitSeconds)}
              tone={qUrgent ? 'error' : 'primary'}
              heightClass="h-1.5"
              label="Current question time remaining"
            />
          </div>

          <p className="relative z-20 font-body text-base sm:text-lg text-on-surface leading-relaxed">
            {currentQ.text}
          </p>

          <fieldset className="relative z-20 flex flex-col gap-3" aria-label="Answer Options">
            <legend className="sr-only">Select your answer</legend>
            {currentQ.options.map((opt, idx) => {
              const checked = selectedIndices.includes(idx);
              const letter = String.fromCharCode(65 + idx);
              return (
                <label
                  key={`${currentQ.id}-opt-${idx}`}
                  className={`flex items-start gap-3.5 p-4 rounded-md cursor-pointer transition-colors ${
                    checked
                      ? 'border-2 border-primary bg-primary-container/25'
                      : 'border border-outline-variant hover:border-primary hover:bg-surface-container-low'
                  }`}
                >
                  <input
                    type={currentQ.type === 'Multiple Select' ? 'checkbox' : 'radio'}
                    name={`q-${currentQ.id}`}
                    checked={checked}
                    onChange={() => handleOptionToggle(idx)}
                    className="mt-1 text-primary focus:ring-primary border-outline"
                  />
                  <span
                    className={`font-label text-sm font-semibold w-6 shrink-0 ${
                      checked ? 'text-primary' : 'text-on-surface-variant'
                    }`}
                  >
                    {letter}.
                  </span>
                  <span
                    className={`font-body text-sm sm:text-base text-on-surface ${
                      checked ? 'font-medium' : ''
                    }`}
                  >
                    {opt}
                  </span>
                </label>
              );
            })}
          </fieldset>

          {confirmSkipOpen && (
            <div className="relative z-20 p-4 rounded-md border border-warning/40 bg-warning-container text-on-warning-container flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs leading-relaxed">
                <p className="font-semibold">
                  You have not selected an answer for Question {attempt.currentQuestionIndex + 1}.
                </p>
                <p className="mt-0.5">
                  Once you advance, this question is locked permanently and cannot be revisited.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmSkipOpen(false)}
                  className="px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-on-surface text-xs font-medium"
                >
                  Stay &amp; Answer
                </button>
                <button
                  type="button"
                  onClick={confirmSkipAndAdvance}
                  className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-medium"
                >
                  Skip &amp; Lock Question
                </button>
              </div>
            </div>
          )}

          <div className="relative z-20 pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <span className="font-body text-xs text-on-surface-variant">
              {selectedIndices.length > 0
                ? 'Response recorded and synced.'
                : 'Select an option to record your response.'}
            </span>

            <div className="flex flex-wrap items-center gap-3 ml-auto">
              {!isLastQuestion && examSecondsLeft > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={openEarlySubmitWithCaptcha}
                  className="px-4 py-3 rounded border border-outline-variant bg-surface-container-lowest font-label text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
                >
                  Submit Exam Early
                </button>
              )}
              <button
                type="button"
                disabled={submitting || advancing}
                onClick={handleAdvanceClick}
                className="inline-flex items-center gap-2 px-6 py-3 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-50"
              >
                {advancing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : isLastQuestion ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Save &amp; Submit Examination</span>
                  </>
                ) : (
                  <>
                    <span>Save &amp; Next Question</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </main>

      <ExamCaptchaModal
        open={earlySubmitModalOpen}
        examTitle={attempt.examTitle}
        secondsLeftLabel={formatSecondsCompact(examSecondsLeft)}
        answeredCount={
          new Set([
            ...attempt.answeredQuestionIndices,
            ...(selectedIndices.length > 0 ? [attempt.currentQuestionIndex] : []),
          ]).size
        }
        totalQuestions={attempt.totalQuestions}
        submitting={submitting}
        onCancel={() => setEarlySubmitModalOpen(false)}
        onConfirmSubmit={() => {
          setEarlySubmitModalOpen(false);
          void handleFinalSubmit();
        }}
      />
    </div>
  );
}
