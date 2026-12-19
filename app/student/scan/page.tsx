'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import jsQR from 'jsqr';
import {
  Camera,
  QrCode,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  VideoOff,
  Loader2,
} from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import { PublicStudentAttempt } from '@/lib/types';

export default function StudentScanQRPage() {
  const router = useRouter();
  const { studentProfile } = usePariksharthi();
  const { authUser, authToken } = useFirebase();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const verifyingRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const verifyAndJoin = useCallback(
    async (rawToken: string) => {
      if (!rawToken.trim() || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      setJoinError(null);

      const studentId = authUser?.id || `stu-${studentProfile.rollNo || 'guest'}`;
      const studentName = authUser?.name || studentProfile.fullName;
      const rollNo = authUser?.registrationNumber || studentProfile.rollNo;

      const result = await safeFetchJson<{ attempt?: PublicStudentAttempt; error?: string }>(
        '/api/sessions/join',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            token: rawToken.trim(),
            studentId,
            studentName,
            rollNo,
          }),
        }
      );

      if (!result.ok || !result.data?.attempt) {
        setJoinError(
          result.error ||
            'QR code expired. Please scan the latest QR code displayed in your classroom.'
        );
        verifyingRef.current = false;
        setVerifying(false);
        return;
      }

      stopCamera();
      try {
        window.sessionStorage.setItem('pariksharthi_active_attempt_id', result.data.attempt.id);
      } catch {
        // Ignore storage restrictions
      }
      router.push(`/student/exam/${result.data.attempt.id}`);
    },
    [
      authToken,
      authUser?.id,
      authUser?.name,
      authUser?.registrationNumber,
      studentProfile.fullName,
      studentProfile.rollNo,
      stopCamera,
      router,
    ]
  );

  const startCamera = async () => {
    setCameraError(null);
    setJoinError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is unavailable in this browser context. Paste the classroom QR link below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        'Unable to access camera. Allow camera permission or paste the live classroom QR link below.'
      );
      setCameraActive(false);
    }
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraActive || verifying) return;
    const scanTimer = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return;

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      const decoded = jsQR(imageData.data, width, height, {
        inversionAttempts: 'dontInvert',
      });
      if (decoded?.data) {
        void verifyAndJoin(decoded.data);
      }
    }, 220);

    return () => window.clearInterval(scanTimer);
  }, [cameraActive, verifying, verifyAndJoin]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void verifyAndJoin(manualInput);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 text-primary font-label text-xs font-medium">
          <ShieldCheck className="w-4 h-4" />
          <span>Classroom QR Authentication Required</span>
        </div>
        <h1 className="font-headline text-3xl font-bold text-on-surface">
          Scan Classroom QR Code
        </h1>
        <p className="font-body text-sm text-on-surface-variant">
          Point your camera at the dynamic QR code displayed on your classroom smartboard or
          projector. Each QR code expires every 10 seconds.
        </p>
      </header>

      {joinError && (
        <div
          role="alert"
          className="px-4 py-3.5 rounded-md border border-error/30 bg-error-container text-on-error-container text-sm font-medium flex items-start gap-2.5"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{joinError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Camera Scanner */}
        <section className="md:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-title text-base font-semibold text-on-surface flex items-center gap-2">
              <Camera className="w-4 h-4 text-primary" />
              <span>Live Camera Scanner</span>
            </h2>
            {cameraActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container-low"
              >
                <VideoOff className="w-3.5 h-3.5" />
                <span>Stop Camera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-primary text-on-primary text-xs font-medium hover:opacity-95"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Start Camera Scan</span>
              </button>
            )}
          </div>

          <div className="relative aspect-[4/3] w-full rounded-md overflow-hidden bg-surface border border-outline-variant flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {!cameraActive && (
              <div className="p-6 text-center flex flex-col items-center gap-3">
                <QrCode className="w-12 h-12 text-on-surface-variant" />
                <p className="font-body text-sm text-on-surface-variant max-w-xs">
                  {cameraError ??
                    'Tap Start Camera Scan to authenticate against the classroom QR code.'}
                </p>
              </div>
            )}

            {verifying && (
              <div className="absolute inset-0 bg-on-surface/90 flex flex-col items-center justify-center gap-2 text-white">
                <Loader2 className="w-8 h-8 animate-spin" />
                <span className="font-label text-xs font-medium">
                  Verifying 10s QR Token...
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Manual / Fallback Token Entry + Candidate Info */}
        <section className="md:col-span-5 flex flex-col gap-5">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
            <p className="font-label text-xs text-on-surface-variant">Authenticated Candidate</p>
            <p className="font-title text-sm font-semibold text-on-surface">
              {studentProfile.fullName}
            </p>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              Roll No: {studentProfile.rollNo} · {studentProfile.courseDepartment}
            </p>
          </div>

          <form
            onSubmit={handleManualSubmit}
            className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-4"
          >
            <div>
              <h2 className="font-title text-base font-semibold text-on-surface">
                Paste Classroom QR Link or Token
              </h2>
              <p className="font-body text-xs text-on-surface-variant mt-1">
                If your device camera is unavailable, paste the live join link or token from the
                classroom display within its 10-second window.
              </p>
            </div>

            <textarea
              rows={3}
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="https://.../student/join?token=... or token string"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface text-xs font-mono text-on-surface focus:border-primary focus:outline-none"
            />

            <button
              type="submit"
              disabled={verifying || !manualInput.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-50"
            >
              <span>{verifying ? 'Verifying...' : 'Verify & Start Examination'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <Link
            href="/student"
            className="text-center font-label text-xs font-medium text-primary hover:underline"
          >
            Back to Dashboard
          </Link>
        </section>
      </div>
    </main>
  );
}
