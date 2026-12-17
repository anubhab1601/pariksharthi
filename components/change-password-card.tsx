'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { updatePassword } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';

export function ChangePasswordCard() {
  const { authToken } = useFirebase();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!currentPassword || newPassword.length < 8) {
      setErrorMsg('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }

    setSaving(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const { ok, data, error } = await safeFetchJson<{ ok?: boolean; error?: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            currentPassword,
            newPassword,
            confirmPassword,
          }),
        }
      );

      if (!ok || !data?.ok) {
        setErrorMsg(error || data?.error || 'Unable to update password.');
        return;
      }

      if (auth.currentUser) {
        await updatePassword(auth.currentUser, newPassword).catch(() => {});
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg('Password updated successfully.');
    } catch {
      setErrorMsg('Unable to update password right now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <div>
            <h2 className="font-title text-base font-semibold text-on-surface">
              Account Security &amp; Password
            </h2>
            <p className="font-body text-xs text-on-surface-variant">
              Change your password or use email recovery if you forgot your current password.
            </p>
          </div>
        </div>
        <Link
          href="/forgot-password"
          className="font-label text-xs font-medium text-primary hover:underline shrink-0"
        >
          Forgot Password?
        </Link>
      </div>

      {successMsg && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded bg-success-container text-on-success-container text-xs font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded bg-error-container text-on-error-container text-xs font-medium"
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">Current Password</span>
          <input
            type={showPasswords ? 'text' : 'password'}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">New Password</span>
          <input
            type={showPasswords ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min. 8 characters"
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-xs font-medium text-on-surface">
            Confirm New Password
          </span>
          <input
            type={showPasswords ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </label>

        <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setShowPasswords((prev) => !prev)}
            className="inline-flex items-center gap-1.5 font-label text-xs text-on-surface-variant hover:text-on-surface"
          >
            {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showPasswords ? 'Hide passwords' : 'Show passwords'}</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95 disabled:opacity-60"
          >
            {saving ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </section>
  );
}
