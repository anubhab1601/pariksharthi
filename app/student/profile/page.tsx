'use client';

import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { ChangePasswordCard } from '@/components/change-password-card';
import { StudentProfile } from '@/lib/types';
import { safeFetchJson } from '@/lib/safe-fetch';
import { updateProfile } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import type { PublicAuthUser } from '@/lib/auth-backend';
import { isNamePlaceholderOrRegNo } from '@/lib/candidate-label';

function StudentProfileForm({
  studentProfile,
  authToken,
  onServerSaved,
  onSaveLocal,
}: {
  studentProfile: StudentProfile;
  authToken: string | null;
  onServerSaved: (user: PublicAuthUser, token: string) => void;
  onSaveLocal: (patch: Partial<StudentProfile>) => void;
}) {
  const initialFullName = isNamePlaceholderOrRegNo(
    studentProfile.fullName,
    studentProfile.rollNo,
    studentProfile.email
  )
    ? ''
    : studentProfile.fullName;

  const [fullName, setFullName] = useState(initialFullName);
  const [rollNo, setRollNo] = useState(studentProfile.rollNo);
  const [courseDepartment, setCourseDepartment] = useState(studentProfile.courseDepartment);
  const [semester, setSemester] = useState(studentProfile.semester);
  const [email, setEmail] = useState(studentProfile.email);
  const [notifyExamPublished, setNotifyExamPublished] = useState(
    studentProfile.notifyExamPublished
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanReg = rollNo.trim().toUpperCase();

    if (cleanName.length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters).');
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const res = await safeFetchJson<{
        user?: PublicAuthUser;
        token?: string;
        error?: string;
      }>('/api/auth/me', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          name: cleanName,
          registrationNumber: cleanReg || undefined,
          department: courseDepartment.trim() || undefined,
        }),
      });

      if (!res.ok) {
        setErrorMsg(res.error || 'Unable to save profile right now.');
        return;
      }

      if (res.data?.user && res.data?.token) {
        onServerSaved(res.data.user, res.data.token);
      }

      if (auth.currentUser) {
        void updateProfile(auth.currentUser, {
          displayName: res.data?.user?.name || cleanName,
        }).catch(() => {});
      }

      onSaveLocal({
        fullName: res.data?.user?.name || cleanName,
        rollNo: res.data?.user?.registrationNumber || cleanReg || studentProfile.rollNo,
        courseDepartment: courseDepartment.trim() || studentProfile.courseDepartment,
        semester: semester.trim() || studentProfile.semester,
        email: res.data?.user?.email || email.trim() || studentProfile.email,
        notifyExamPublished,
        notifyReminders: false,
      });

      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-6">
      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded border border-error/25 bg-error-container text-on-error-container text-sm font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Profile saved and updated across your examinations and results.</span>
        </div>
      )}

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-title text-base font-semibold text-on-surface">
          Personal &amp; Academic Details
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Full Name</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              University Registration Number
            </span>
            <input
              type="text"
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value)}
              placeholder="e.g. 2401020323"
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm font-mono text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              Course &amp; Department
            </span>
            <input
              type="text"
              value={courseDepartment}
              onChange={(e) => setCourseDepartment(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Semester</span>
            <input
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="font-label text-xs font-medium text-on-surface">
              CGU Mail ID
            </span>
            <input
              type="email"
              value={email}
              readOnly
              onChange={(e) => setEmail(e.target.value)}
              placeholder="university_mail@cgu-odisha.ac.in"
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface text-sm text-on-surface-variant"
            />
          </label>
        </div>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-title text-base font-semibold text-on-surface">
          Notification Preferences
        </h2>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Notify me when examination results are published
          </span>
          <input
            type="checkbox"
            checked={notifyExamPublished}
            onChange={(e) => setNotifyExamPublished(e.target.checked)}
            className="rounded text-primary focus:ring-primary border-outline"
          />
        </label>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
        >
          {saving ? 'Saving Profile...' : 'Save Profile'}
        </button>
      </div>
    </form>
  );
}

export default function StudentProfileSettingsPage() {
  const { hydrated, studentProfile, updateStudentProfile } = usePariksharthi();
  const { authToken, setAuthSession } = useFirebase();

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface">Profile &amp; Settings</h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Manage your academic profile, password, and notification preferences.
        </p>
      </header>

      <StudentProfileForm
        key={hydrated ? `${studentProfile.fullName}:${studentProfile.rollNo}` : 'ssr'}
        studentProfile={studentProfile}
        authToken={authToken}
        onServerSaved={setAuthSession}
        onSaveLocal={updateStudentProfile}
      />

      <ChangePasswordCard />
    </main>
  );
}
