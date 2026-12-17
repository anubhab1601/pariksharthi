'use client';

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { ChangePasswordCard } from '@/components/change-password-card';
import { StudentProfile } from '@/lib/types';

function StudentProfileForm({
  studentProfile,
  onSave,
}: {
  studentProfile: StudentProfile;
  onSave: (patch: Partial<StudentProfile>) => void;
}) {
  const [fullName, setFullName] = useState(studentProfile.fullName);
  const [courseDepartment, setCourseDepartment] = useState(studentProfile.courseDepartment);
  const [semester, setSemester] = useState(studentProfile.semester);
  const [email, setEmail] = useState(studentProfile.email);
  const [notifyExamPublished, setNotifyExamPublished] = useState(
    studentProfile.notifyExamPublished
  );
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      fullName: fullName.trim() || studentProfile.fullName,
      courseDepartment: courseDepartment.trim() || studentProfile.courseDepartment,
      semester: semester.trim() || studentProfile.semester,
      email: email.trim() || studentProfile.email,
      notifyExamPublished,
      notifyReminders: false,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-6">
      {savedNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Profile and notification preferences saved.</span>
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
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">
              University Registration Number
            </span>
            <input
              type="text"
              value={studentProfile.rollNo}
              readOnly
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface text-sm font-mono text-on-surface-variant"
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
              onChange={(e) => setEmail(e.target.value)}
              placeholder="university_mail@cgu-odisha.ac.in"
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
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
          className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
        >
          Save Profile
        </button>
      </div>
    </form>
  );
}

export default function StudentProfileSettingsPage() {
  const { hydrated, studentProfile, updateStudentProfile } = usePariksharthi();

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface">Profile &amp; Settings</h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Manage your academic profile, password, and notification preferences.
        </p>
      </header>

      <StudentProfileForm
        key={hydrated ? 'hydrated' : 'ssr'}
        studentProfile={studentProfile}
        onSave={updateStudentProfile}
      />

      <ChangePasswordCard />
    </main>
  );
}
