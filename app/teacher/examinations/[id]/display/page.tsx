'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  RefreshCw,
  Users,
  CheckCircle2,
  ShieldCheck,
  Activity,
  Clock,
  Copy,
  Check,
  Play,
  Square,
  PauseCircle,
  BarChart3,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { ClassroomSessionStatus, PublicClassroomSession } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { formatSecondsCompact } from '@/lib/timing';
import { computeClockOffsetMs, computeSynchronizedSecondsLeft } from '@/lib/countdown-sync';
import type { QrWorkerRequest, QrWorkerResponse } from '@/lib/qr-precompute.worker';

interface QrPayload {
  qrDataUrl: string;
  joinUrl: string;
  token: string;
  ttlSeconds: number;
  serverNow?: number;
  session?: PublicClassroomSession;
}

interface PrefetchedQr extends QrPayload {
  fetchedAt: number;
}

export default function ClassroomQRDisplayPage() {
  const params = useParams<{ id: string }>();
  const { examinations, questions, teacherProfile, updateExamination, hydrated } = usePariksharthi();
  const { authUser, authToken, authReady } = useFirebase();

  const exam = hydrated
    ? examinations.find((e) => e.id === params.id) ?? examinations[0]
    : undefined;

  const [session, setSession] = useState<PublicClassroomSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [joinUrl, setJoinUrl] = useState<string>('');
  const [qrToken, setQrToken] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState<number>(10);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [confirmCloseSession, setConfirmCloseSession] = useState(false);
  const [closingSession, setClosingSession] = useState(false);
  const [copied, setCopied] = useState(false);

  const localExpiresAtRef = useRef<number>(0);
  const ttlSecondsRef = useRef<number>(10);
  const prefetchedRef = useRef<PrefetchedQr | null>(null);
  const fetchInFlightRef = useRef<boolean>(false);
  const prefetchInFlightRef = useRef<boolean>(false);
  const recoveryInFlightRef = useRef<Promise<PublicClassroomSession | null> | null>(null);
  const currentSessionStatusRef = useRef<ClassroomSessionStatus | undefined>(undefined);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const workerRef = useRef<Worker | null>(null);
  const workerPendingRef = useRef<
    Map<string, { resolve: (val: PrefetchedQr | null) => void }>
  >(new Map());

  const applySessionSync = useCallback((nextSession: PublicClassroomSession | undefined) => {
    if (!nextSession) return;
    const now = Date.now();
    if (typeof nextSession.serverNow === 'number') {
      setClockOffsetMs(computeClockOffsetMs(nextSession.serverNow, now));
    }
    setClockNow(now);
    currentSessionStatusRef.current = nextSession.status;
    setSession(nextSession);
  }, []);

  // Dedicated background Web Worker for zero-latency off-thread QR pre-computation
  useEffect(() => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
    const pendingMap = workerPendingRef.current;
    let worker: Worker | null = null;
    try {
      worker = new Worker(
        new URL('../../../../../lib/qr-precompute.worker.ts', import.meta.url)
      );
      worker.onmessage = (event: MessageEvent<QrWorkerResponse>) => {
        const msg = event.data;
        const entry = pendingMap.get(msg.requestId);
        if (!entry) return;
        pendingMap.delete(msg.requestId);
        if (msg.ok && msg.payload?.qrDataUrl) {
          entry.resolve({
            qrDataUrl: msg.payload.qrDataUrl,
            joinUrl: msg.payload.joinUrl,
            token: msg.payload.token,
            ttlSeconds: msg.payload.ttlSeconds ?? 10,
            serverNow: msg.payload.serverNow,
            session: msg.payload.session,
            fetchedAt: msg.payload.fetchedAt,
          });
        } else {
          entry.resolve(null);
        }
      };
      worker.onerror = () => {
        for (const [reqId, entry] of pendingMap.entries()) {
          pendingMap.delete(reqId);
          entry.resolve(null);
        }
      };
      workerRef.current = worker;
    } catch {
      workerRef.current = null;
    }

    return () => {
      for (const [reqId, entry] of pendingMap.entries()) {
        pendingMap.delete(reqId);
        entry.resolve(null);
      }
      if (worker) {
        worker.terminate();
      }
      workerRef.current = null;
    };
  }, []);

  const applyQrPayload = useCallback(
    (payload: QrPayload) => {
      const ttl = Math.max(5, payload.ttlSeconds || 10);
      const displayDurationMs = ttl * 1000;

      ttlSecondsRef.current = ttl;
      localExpiresAtRef.current = Date.now() + displayDurationMs;

      setQrDataUrl(payload.qrDataUrl);
      setJoinUrl(payload.joinUrl);
      setQrToken(payload.token);
      setSecondsLeft(ttl);
      if (payload.session) {
        const incoming = payload.session;
        const now = Date.now();
        if (typeof incoming.serverNow === 'number') {
          setClockOffsetMs(computeClockOffsetMs(incoming.serverNow, now));
        }
        setClockNow(now);
        setSession(incoming);
      } else if (typeof payload.serverNow === 'number') {
        setClockOffsetMs(computeClockOffsetMs(payload.serverNow, Date.now()));
      }
      setErrorMsg(null);
    },
    []
  );

  const currentSessionId = session?.id;
  const currentSessionStatus = session?.status;

  const recoverClassroomSession = useCallback(
    async (desiredStatus?: ClassroomSessionStatus): Promise<PublicClassroomSession | null> => {
      if (!exam) return null;
      if (recoveryInFlightRef.current) {
        return recoveryInFlightRef.current;
      }

      const promise = (async () => {
        const examQuestions = (exam.questionIds ?? [])
          .map((qId) => questions.find((q) => q.id === qId))
          .filter((q): q is NonNullable<typeof q> => Boolean(q));

        const result = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
          '/api/sessions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              exam,
              questions: examQuestions,
              preferredSessionId: currentSessionId || exam.activeSessionId,
              teacherName: authUser?.name || teacherProfile.fullName,
              teacherEmail: authUser?.email,
              status:
                desiredStatus ??
                (currentSessionStatusRef.current === 'Live' || currentSessionStatus === 'Live'
                  ? 'Live'
                  : 'Waiting for Students'),
            }),
          }
        );

        if (!result.ok || !result.data?.session) {
          return null;
        }

        const created = result.data.session;
        if (currentSessionId && created.id !== currentSessionId) {
          prefetchedRef.current = null;
        }
        applySessionSync(created);
        setErrorMsg(null);
        updateExamination(exam.id, {
          status: created.status === 'Closed' ? 'Completed' : 'Live',
          activeSessionId: created.id,
        });
        window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
        return created;
      })();

      recoveryInFlightRef.current = promise;
      try {
        return await promise;
      } finally {
        recoveryInFlightRef.current = null;
      }
    },
    [
      exam,
      questions,
      authToken,
      authUser?.name,
      authUser?.email,
      teacherProfile.fullName,
      currentSessionId,
      currentSessionStatus,
      applySessionSync,
      updateExamination,
    ]
  );

  const precomputeViaWorker = useCallback(
    async (sessionId: string, manualRefresh = false): Promise<PrefetchedQr | null> => {
      const worker = workerRef.current;
      if (!worker || typeof window === 'undefined') return null;

      const requestId = `${sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const workerResult = await new Promise<PrefetchedQr | null>((resolve) => {
        const timeout = window.setTimeout(() => {
          workerPendingRef.current.delete(requestId);
          resolve(null);
        }, 4000);

        workerPendingRef.current.set(requestId, {
          resolve: (val) => {
            window.clearTimeout(timeout);
            resolve(val);
          },
        });

        const request: QrWorkerRequest = {
          requestId,
          sessionId,
          origin: window.location.origin,
          authToken,
          manualRefresh,
        };
        worker.postMessage(request);
      });

      if (workerResult?.qrDataUrl && typeof window !== 'undefined') {
        const preloadImg = new window.Image();
        preloadImg.src = workerResult.qrDataUrl;
        if (typeof preloadImg.decode === 'function') {
          await preloadImg.decode().catch(() => {});
        }
      }

      return workerResult;
    },
    [authToken]
  );

  const fetchQrFromServer = useCallback(
    async (sessionId: string, manualRefresh = false): Promise<PrefetchedQr | null> => {
      const requestQrOnce = async (targetSessionId: string) => {
        const workerQr = await precomputeViaWorker(targetSessionId, manualRefresh);
        if (workerQr) {
          return { qr: workerQr, status: 200, error: null as string | null };
        }
        const manualQuery = manualRefresh ? '?manual=1' : '';
        const res = await safeFetchJson<QrPayload & { error?: string }>(
          `/api/sessions/${targetSessionId}/qr${manualQuery}`,
          {
            method: 'POST',
            cache: 'no-store',
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          }
        );
        if (!res.ok || !res.data?.qrDataUrl) {
          return {
            qr: null as PrefetchedQr | null,
            status: res.status,
            error: res.error || 'Unable to refresh QR code.',
          };
        }
        const qrUrl = res.data.qrDataUrl;
        if (typeof window !== 'undefined') {
          const preloadImg = new window.Image();
          preloadImg.src = qrUrl;
          if (typeof preloadImg.decode === 'function') {
            await preloadImg.decode().catch(() => {});
          }
        }
        return {
          qr: {
            qrDataUrl: qrUrl,
            joinUrl: res.data.joinUrl,
            token: res.data.token,
            ttlSeconds: res.data.ttlSeconds ?? 10,
            serverNow: res.data.serverNow,
            session: res.data.session,
            fetchedAt: Date.now(),
          },
          status: res.status,
          error: null as string | null,
        };
      };

      let attempt = await requestQrOnce(sessionId);
      if (
        !attempt.qr &&
        (attempt.status === 404 || /session not found/i.test(attempt.error || ''))
      ) {
        const recovered = await recoverClassroomSession();
        if (recovered && recovered.status !== 'Closed') {
          attempt = await requestQrOnce(recovered.id);
        }
      }

      if (!attempt.qr) {
        if (attempt.status === 409 || /closed/i.test(attempt.error || '')) {
          setSession((prev) => (prev ? { ...prev, status: 'Closed' } : prev));
          setErrorMsg(null);
          return null;
        }
        setErrorMsg(attempt.error || 'Unable to refresh QR code.');
        return null;
      }

      return attempt.qr;
    },
    [precomputeViaWorker, authToken, recoverClassroomSession]
  );

  const refreshQrNow = useCallback(
    async (sessionId: string, options?: { manual?: boolean }) => {
      if (fetchInFlightRef.current && !options?.manual) return;
      fetchInFlightRef.current = true;
      try {
        prefetchedRef.current = null;
        const fresh = await fetchQrFromServer(sessionId, Boolean(options?.manual));
        if (fresh) {
          applyQrPayload(fresh);
        }
      } finally {
        fetchInFlightRef.current = false;
      }
    },
    [applyQrPayload, fetchQrFromServer]
  );

  const prefetchNextQr = useCallback(
    async (sessionId: string) => {
      if (prefetchInFlightRef.current || prefetchedRef.current) return;
      prefetchInFlightRef.current = true;
      try {
        const next = await fetchQrFromServer(sessionId, false);
        if (next) {
          prefetchedRef.current = next;
        }
      } finally {
        prefetchInFlightRef.current = false;
      }
    },
    [fetchQrFromServer]
  );

  // Ensure a classroom session exists on the server for this exam
  useEffect(() => {
    if (!authReady || !hydrated || !exam) return;
    let active = true;

    const initSession = async () => {
      const examQuestions = (exam.questionIds ?? [])
        .map((qId) => questions.find((q) => q.id === qId))
        .filter((q): q is NonNullable<typeof q> => Boolean(q));

      const result = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
        '/api/sessions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            exam,
            questions: examQuestions,
            preferredSessionId: exam.activeSessionId,
            teacherName: authUser?.name || teacherProfile.fullName,
            teacherEmail: authUser?.email,
            status: 'Waiting for Students',
          }),
        }
      );

      if (!active) return;

      if (!result.ok || !result.data?.session) {
        setErrorMsg(result.error || 'Could not initialize classroom session.');
        return;
      }

      const created = result.data.session;
      setErrorMsg(null);
      applySessionSync(created);
      updateExamination(exam.id, {
        status: created.status === 'Closed' ? 'Completed' : 'Live',
        activeSessionId: created.id,
      });
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
      await refreshQrNow(created.id);
    };

    void initSession();
    return () => {
      active = false;
    };
    // Only re-initialize if exam.id or hydration completes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, hydrated, exam?.id]);

  // Smooth 10s countdown with tight 800ms pre-computation so QRs never overstay the 10s classroom window
  useEffect(() => {
    if (!session?.id || session.status === 'Closed') {
      prefetchedRef.current = null;
      return;
    }
    const sessionId = session.id;

    const tick = window.setInterval(() => {
      const expiresAt = localExpiresAtRef.current;
      if (!expiresAt) return;

      const remainingMs = expiresAt - Date.now();

      // Trigger background Web Worker QR pre-computation 800ms before expiry (strict 10s validity)
      if (remainingMs <= 800 && remainingMs > 0) {
        void prefetchNextQr(sessionId);
      }

      if (remainingMs <= 0) {
        if (prefetchedRef.current) {
          const ready = prefetchedRef.current;
          prefetchedRef.current = null;
          applyQrPayload(ready);
        } else if (!fetchInFlightRef.current) {
          void refreshQrNow(sessionId);
        }
        return;
      }

      const nextSec = Math.min(ttlSecondsRef.current, Math.max(1, Math.ceil(remainingMs / 1000)));
      setSecondsLeft(nextSec);
    }, 100);

    return () => window.clearInterval(tick);
  }, [session?.id, session?.status, applyQrPayload, prefetchNextQr, refreshQrNow]);

  // Track synchronized shared exam countdown in exact lockstep with student exam clock
  const isLiveWithEnd = Boolean(session?.status === 'Live' && session?.durationEndAt);
  useEffect(() => {
    if (!isLiveWithEnd) return;
    const timer = window.setInterval(() => {
      setClockNow(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [isLiveWithEnd]);

  const sharedExamSecondsLeft = session
    ? computeSynchronizedSecondsLeft({
        durationEndAt: session.durationEndAt,
        clockOffsetMs,
        fallbackDurationMinutes: session.durationMinutes || exam?.durationMinutes || 30,
        status: session.status,
        clientNow: clockNow,
      })
    : null;

  // Poll live joined, lobby & submitted counters every 5 seconds while open (paused when tab is hidden or session closed)
  useEffect(() => {
    if (!session?.id || session.status === 'Closed') return;
    const sessionId = session.id;
    const pollOnce = async () => {
      const result = await safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
        `/api/sessions/${sessionId}`,
        {
          cache: 'no-store',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        }
      );
      if (result.ok && result.data?.session) {
        const latest = result.data.session;
        setErrorMsg(null);
        applySessionSync(latest);
        if (latest.status === 'Closed' && exam) {
          setQrDataUrl('');
          prefetchedRef.current = null;
          setConfirmCloseSession(false);
          updateExamination(exam.id, {
            status: 'Completed',
            resultsPublished: latest.resultsPublished,
          });
          setStatusBanner(
            latest.resultsPublished
              ? 'Examination ended. Active attempts were submitted and results were auto-released to Results & Reports.'
              : 'Examination ended. All attempts were submitted and are now available in Results & Reports.'
          );
          window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
        }
      } else if (
        result.status === 404 ||
        /session not found/i.test(result.error || '')
      ) {
        const recovered = await recoverClassroomSession();
        if (recovered && recovered.status !== 'Closed') {
          await refreshQrNow(recovered.id);
        }
      }
    };
    const pollIntervalMs = session.status === 'Waiting for Students' ? 2000 : 5000;
    const initial = window.setTimeout(() => {
      void pollOnce();
    }, 0);
    const poller = window.setInterval(() => {
      void pollOnce();
    }, pollIntervalMs);
    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        void pollOnce();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(poller);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [
    session?.id,
    session?.status,
    exam,
    authToken,
    updateExamination,
    applySessionSync,
    recoverClassroomSession,
    refreshQrNow,
  ]);

  const handleStatusChange = async (nextStatus: ClassroomSessionStatus) => {
    if (!session || closingSession) return;
    if (nextStatus === 'Closed') {
      setClosingSession(true);
    }
    try {
      const sendPatch = (targetId: string) =>
        safeFetchJson<{ session?: PublicClassroomSession; error?: string }>(
          `/api/sessions/${targetId}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify(
              nextStatus === 'Closed'
                ? { status: 'Closed', stopEarly: true }
                : { status: nextStatus }
            ),
          }
        );

      let result = await sendPatch(session.id);
      if (
        !result.ok &&
        (result.status === 404 || /session not found/i.test(result.error || ''))
      ) {
        const recovered = await recoverClassroomSession(nextStatus);
        if (recovered) {
          result = await sendPatch(recovered.id);
        }
      }

      if (result.ok && result.data?.session) {
        const updated = result.data.session;
        setErrorMsg(null);
        applySessionSync(updated);
        if (exam) {
          updateExamination(exam.id, {
            status: updated.status === 'Closed' ? 'Completed' : 'Live',
            resultsPublished: updated.resultsPublished,
          });
        }
        if (nextStatus === 'Closed') {
          setQrDataUrl('');
          prefetchedRef.current = null;
          setConfirmCloseSession(false);
          setStatusBanner(
            updated.resultsPublished
              ? 'Session closed and exam ended for all students. Results were auto-released in Results & Reports.'
              : 'Session closed and exam ended for all students. Graded submissions are now ready in Results & Reports.'
          );
        } else if (nextStatus === 'Live') {
          setStatusBanner('Examination started live. Synchronized countdown is active for all students.');
        } else {
          setStatusBanner(null);
        }
        window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
        if (nextStatus !== 'Closed') {
          await refreshQrNow(updated.id);
        }
      } else if (result.error) {
        setErrorMsg(result.error);
      }
    } finally {
      if (nextStatus === 'Closed') {
        setClosingSession(false);
      }
    }
  };

  const handleCopyToken = async () => {
    if (!joinUrl && !qrToken) return;
    try {
      await navigator.clipboard.writeText(joinUrl || qrToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  if (!hydrated) {
    return (
      <main className="flex-1 p-8 max-w-5xl w-full mx-auto">
        <p className="text-sm text-on-surface-variant">Loading classroom session...</p>
      </main>
    );
  }

  if (!exam) {
    return (
      <main className="flex-1 p-8 max-w-5xl w-full mx-auto">
        <p className="text-sm text-on-surface-variant">Examination not found.</p>
      </main>
    );
  }

  const inLobbyCount = session ? session.waitingCount ?? 0 : 0;

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link
            href={`/teacher/examinations/${exam.id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Examination</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5 mt-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                session?.status === 'Closed'
                  ? 'bg-error-container text-on-error-container'
                  : session?.status === 'Live'
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-warning-container text-on-warning-container'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-current" />
              {session?.status ?? 'Waiting for Students'}
            </span>
            <span className="font-mono text-xs text-on-surface-variant">
              {exam.subject} · {exam.courseClass}
            </span>
          </div>
          <h1 className="font-headline text-2xl sm:text-3xl font-bold text-on-surface">
            {exam.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/teacher/examinations/${exam.id}/monitor`}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
          >
            <Activity className="w-4 h-4 text-success" />
            <span>Live Monitoring</span>
          </Link>
          {session?.status !== 'Live' && (
            <button
              type="button"
              onClick={() => handleStatusChange('Live')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Live</span>
            </button>
          )}
          {session?.status === 'Live' && (
            <button
              type="button"
              onClick={() => handleStatusChange('Waiting for Students')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              <span>Waiting Mode</span>
            </button>
          )}
          {session?.status !== 'Closed' && (
            !confirmCloseSession ? (
              <button
                type="button"
                disabled={closingSession}
                onClick={() => setConfirmCloseSession(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-error-container text-on-error-container font-label text-xs font-semibold hover:opacity-95 disabled:opacity-50"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Close Session</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-error/40 bg-error-container text-on-error-container">
                <span className="font-label text-xs font-medium">End exam for all students?</span>
                <button
                  type="button"
                  disabled={closingSession}
                  onClick={() => setConfirmCloseSession(false)}
                  className="px-2.5 py-1 rounded bg-surface-container-lowest text-on-surface text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={closingSession}
                  onClick={() => void handleStatusChange('Closed')}
                  className="px-2.5 py-1 rounded bg-error text-on-error text-xs font-semibold disabled:opacity-50"
                >
                  {closingSession ? 'Ending...' : 'Confirm End'}
                </button>
              </div>
            )
          )}
        </div>
      </header>

      {(!session || session.status === 'Waiting for Students') && (
        <div
          role="status"
          className="px-4 py-3 rounded-md border border-warning/35 bg-warning-container text-on-warning-container text-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <p className="font-semibold" data-testid="waiting-lobby-count">
              Waiting Mode Active ({inLobbyCount} student{inLobbyCount === 1 ? '' : 's'} in lobby)
            </p>
            <p className="text-xs opacity-90 mt-0.5">
              Students can scan the QR code and join the waiting room, but cannot start the exam or see questions. Click <strong>Start Live</strong> to unlock the exam and begin the synchronized countdown for everyone.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="font-mono text-xs font-bold tabular-nums px-2.5 py-1.5 rounded bg-surface-container-lowest/80 text-on-surface border border-warning/30">
              Time Remaining: {formatSecondsCompact(sharedExamSecondsLeft ?? exam.durationMinutes * 60)} (Paused)
            </span>
            <button
              type="button"
              disabled={!session}
              onClick={() => handleStatusChange('Live')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Live Now</span>
            </button>
          </div>
        </div>
      )}

      {session?.status === 'Live' && sharedExamSecondsLeft !== null && (
        <div className="px-4 py-2.5 rounded-md border border-primary/25 bg-primary-container/30 text-on-surface text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            Synchronized Exam Timer Active — all students share the exact same end time.
          </span>
          <span
            data-testid="faculty-time-remaining"
            className="font-mono text-sm font-bold text-primary tabular-nums"
          >
            Time Remaining: {formatSecondsCompact(sharedExamSecondsLeft)}
          </span>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex flex-wrap items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusBanner}</span>
          </span>
          {session?.status === 'Closed' && (
            <Link
              href={`/teacher/results?examId=${encodeURIComponent(exam.id)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:opacity-95 whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>View Results &amp; Reports</span>
            </Link>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded border border-error/30 bg-error-container text-on-error-container text-sm font-medium"
        >
          {errorMsg}
        </div>
      )}

      {/* Main Projector / Smartboard Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-10 flex flex-col items-center justify-center gap-6 text-center">
          <div className="flex items-center gap-2 text-primary font-label text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            <span>Classroom QR Display</span>
          </div>

          {session?.status === 'Closed' ? (
            <div className="py-16 px-6 flex flex-col items-center gap-3">
              <p className="font-headline text-2xl font-bold text-on-surface">
                Classroom Session Closed
              </p>
              <p className="font-body text-sm text-on-surface-variant max-w-md">
                QR entry has ended and all active attempts have been submitted automatically. Review scores in Results &amp; Reports.
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  href={`/teacher/results?examId=${encodeURIComponent(exam.id)}`}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>View Results &amp; Reports</span>
                </Link>
                <button
                  type="button"
                  onClick={() => handleStatusChange('Waiting for Students')}
                  className="px-4 py-2.5 rounded border border-outline-variant bg-surface text-on-surface font-label text-sm font-medium hover:bg-surface-container-low"
                >
                  Reopen in Waiting Mode
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="p-4 bg-white rounded-md border border-outline-variant">
                {qrDataUrl ? (
                  // Data URL generated locally on server via `qrcode`
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt="Live Classroom Examination QR Code"
                    className="w-64 h-64 sm:w-80 sm:h-80 object-contain"
                  />
                ) : (
                  <div className="w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center text-sm text-on-surface-variant">
                    Generating QR code...
                  </div>
                )}
              </div>

              <div className="w-full max-w-sm flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-on-surface-variant">10s Rotating Token</span>
                  <span className="font-mono text-primary font-semibold tabular-nums">
                    {String(secondsLeft).padStart(2, '0')}s
                  </span>
                </div>
                <div className="w-full h-2 bg-surface-container-low rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, (secondsLeft / 10) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => session?.id && void refreshQrNow(session.id, { manual: true })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh QR</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success" />
                      <span>Copied Join Link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Join Link</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </section>

        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-xs text-on-surface-variant">Joined</span>
                <Users className="w-4 h-4 text-primary" />
              </div>
              <p className="font-headline text-2xl font-bold text-on-surface tabular-nums mt-1">
                {session?.joinedCount ?? 0}
              </p>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-xs text-on-surface-variant">Waiting</span>
                <Clock className="w-4 h-4 text-warning" />
              </div>
              <p className="font-headline text-2xl font-bold text-warning tabular-nums mt-1">
                {inLobbyCount}
              </p>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-xs text-on-surface-variant">Submitted</span>
                <CheckCircle2 className="w-4 h-4 text-success" />
              </div>
              <p className="font-headline text-2xl font-bold text-success tabular-nums mt-1">
                {session?.submittedCount ?? 0}
              </p>
            </div>
          </div>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
            <h2 className="font-title text-sm font-semibold text-on-surface">
              How Students Join
            </h2>
            <ol className="flex flex-col gap-2 font-body text-sm text-on-surface-variant list-decimal pl-4">
              <li>Open the PARIKSHARTHI Student Dashboard.</li>
              <li>Tap <span className="font-medium text-on-surface">Scan Classroom QR to Join</span>.</li>
              <li>Scan this code to start in fullscreen exam mode.</li>
            </ol>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary" />
              <h2 className="font-title text-sm font-semibold text-on-surface">
                Exam Summary
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-on-surface-variant">Duration</p>
                <p className="font-semibold text-on-surface tabular-nums mt-0.5">
                  {session?.durationMinutes ?? exam.durationMinutes} min
                </p>
              </div>
              <div>
                <p className="text-on-surface-variant">Questions</p>
                <p className="font-semibold text-on-surface tabular-nums mt-0.5">
                  {session?.questionCount ?? exam.questionIds?.length ?? 0}
                </p>
              </div>
              <div>
                <p className="text-on-surface-variant">Navigation</p>
                <p className="font-semibold text-on-surface mt-0.5">One-Way Locked</p>
              </div>
              <div>
                <p className="text-on-surface-variant">Negative Marking</p>
                <p className="font-semibold text-on-surface mt-0.5">
                  {exam.negativeMarking ? `-${exam.negativeMarksValue}` : 'None'}
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
