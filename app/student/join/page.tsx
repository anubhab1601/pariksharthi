'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, AlertTriangle, QrCode, ShieldCheck } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import { PublicStudentAttempt } from '@/lib/types';
import {
  isNamePlaceholderOrRegNo,
  resolveCandidateDisplay,
} from '@/lib/candidate-label';

function StudentJoinInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { studentProfile } = usePariksharthi();
  const { authUser, authReady, authToken } = useFirebase();
  const submittedTokenRef = useRef<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(
    token ? null : 'Missing classroom QR token. Please scan the live QR code displayed in class.'
  );

  const resolvedCandidate = resolveCandidateDisplay(
    !isNamePlaceholderOrRegNo(authUser?.name, authUser?.registrationNumber, authUser?.email)
      ? authUser?.name
      : studentProfile.fullName,
    authUser?.registrationNumber || studentProfile.rollNo,
    authUser?.email || studentProfile.email
  );

  useEffect(() => {
    if (!token || !authReady) return;
    if (submittedTokenRef.current === token) return;
    submittedTokenRef.current = token;
    let active = true;

    const studentId = authUser?.id || `stu-${resolvedCandidate.regNo || 'guest'}`;
    const studentName = resolvedCandidate.displayName;
    const rollNo = resolvedCandidate.regNo || studentProfile.rollNo;

    const verifyToken = async () => {
      const result = await safeFetchJson<{ attempt?: PublicStudentAttempt; error?: string }>(
        '/api/sessions/join',
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            token,
            studentId,
            studentName,
            rollNo,
          }),
        }
      );
      if (!active) return;
      if (!result.ok || !result.data?.attempt) {
        setErrorMsg(
          result.error ||
            'QR code expired. Please scan the latest QR code displayed in your classroom.'
        );
        return;
      }
      router.replace(`/student/exam/${result.data.attempt.id}`);
    };

    void verifyToken();
    return () => {
      active = false;
    };
  }, [
    token,
    authReady,
    authToken,
    authUser?.id,
    resolvedCandidate.displayName,
    resolvedCandidate.regNo,
    router,
    studentProfile.rollNo,
  ]);

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-xl w-full mx-auto flex items-center justify-center min-h-[70vh]">
      <section className="w-full bg-surface-container-lowest border border-outline-variant rounded-md p-8 text-center flex flex-col items-center gap-4">
        {!errorMsg ? (
          <>
            <div className="w-12 h-12 rounded-full bg-primary-container text-primary inline-flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <h1 className="font-headline text-2xl font-bold text-on-surface">
              Authenticating Classroom Session
            </h1>
            <p className="font-body text-sm text-on-surface-variant">
              Verifying QR validity and preparing your randomized examination paper...
            </p>
            <div className="inline-flex items-center gap-1.5 text-xs text-primary font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>Candidate: {resolvedCandidate.formatted}</span>
            </div>
          </>
        ) : (
          <>
            <div className="w-12 h-12 rounded-full bg-error-container text-on-error-container inline-flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-headline text-2xl font-bold text-on-surface">
              Classroom QR Verification Failed
            </h1>
            <p className="font-body text-sm text-on-surface-variant leading-relaxed">
              {errorMsg}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href="/student/scan"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
              >
                <QrCode className="w-4 h-4" />
                <span>Scan Latest QR Code</span>
              </Link>
              <Link
                href="/student"
                className="px-4 py-2.5 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
              >
                Back to Dashboard
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

export default function StudentJoinPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 p-8 max-w-xl w-full mx-auto text-center text-sm text-on-surface-variant">
          Verifying classroom QR token...
        </main>
      }
    >
      <StudentJoinInner />
    </Suspense>
  );
}
