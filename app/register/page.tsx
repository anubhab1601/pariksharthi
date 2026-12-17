'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, Eye, EyeOff, Building2 } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  updateProfile,
} from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import type { PublicAuthUser } from '@/lib/auth-backend';

const UNIVERSITY_NAME = 'C. V. Raman Global University';
const CGU_DOMAIN_REGEX = /^[a-z0-9._%+-]+@cgu-odisha\.ac\.in$/i;

export default function RegisterPage() {
  const router = useRouter();
  const { setAuthSession } = useFirebase();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreed, setAgreed] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanRegNo = registrationNumber.trim().toUpperCase();

    if (cleanName.length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!CGU_DOMAIN_REGEX.test(cleanEmail)) {
      setErrorMsg('CGU Mail ID must end with @cgu-odisha.ac.in (e.g. university_mail@cgu-odisha.ac.in).');
      return;
    }
    if (cleanRegNo.length < 3) {
      setErrorMsg('Please enter your University Registration Number.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }
    if (!agreed) {
      setErrorMsg('Please accept the Terms of Service and Academic Integrity Policy.');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    try {
      const { ok, data, error } = await safeFetchJson<{
        user?: PublicAuthUser;
        token?: string;
        error?: string;
      }>('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          registrationNumber: cleanRegNo,
          password,
          confirmPassword,
        }),
      });

      if (!ok || !data?.user || !data?.token) {
        setErrorMsg(error || data?.error || 'Unable to register student account.');
        return;
      }

      // Sync with Firebase Auth when Email/Password provider is enabled
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user).catch(() => {});
      } catch {
        // Continue cleanly when Firebase Email/Password sign-in is not yet toggled on
      }

      setAuthSession(data.user, data.token);
      router.push('/student');
    } catch {
      setErrorMsg('Unable to register right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <main className="max-w-lg w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex flex-col items-center text-center gap-1.5">
          <Link
            href="/"
            aria-label="PARIKSHARTHI Home"
            className="w-10 h-10 rounded bg-primary text-on-primary inline-flex items-center justify-center"
          >
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </Link>
          <h1 className="font-headline text-2xl font-semibold text-on-surface mt-1">
            Student Registration
          </h1>
          <p className="font-body text-xs text-on-surface-variant">
            New student accounts only · {UNIVERSITY_NAME}
          </p>
        </div>

        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded bg-surface border border-outline-variant text-xs text-on-surface">
          <Building2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <span className="font-label text-[11px] text-on-surface-variant block">
              University
            </span>
            <span className="font-title font-semibold text-on-surface">{UNIVERSITY_NAME}</span>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Full Name</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              CGU Mail ID
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="university_mail@cgu-odisha.ac.in"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
            <span className="font-body text-[11px] text-on-surface-variant">
              Must end with @cgu-odisha.ac.in
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              University Registration Number
            </span>
            <input
              type="text"
              required
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              placeholder="e.g. 2201020045"
              className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm font-mono text-on-surface"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Password</span>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 text-on-surface-variant hover:text-on-surface"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Confirm Password
              </span>
              <div className="relative flex items-center">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 text-on-surface-variant hover:text-on-surface"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </label>
          </div>

          <label className="inline-flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 rounded text-primary focus:ring-primary border-outline"
            />
            <span className="font-body text-xs text-on-surface-variant">
              I agree to the PARIKSHARTHI Terms of Service and Academic Integrity Policy.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
          >
            {submitting ? 'Creating Student Account...' : 'Register as Student'}
          </button>
        </form>

        <p className="text-center font-body text-xs text-on-surface-variant">
          Already have an account?{' '}
          <Link href="/login" className="font-label text-xs font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </main>
    </div>
  );
}
