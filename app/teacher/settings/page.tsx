'use client';

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { TeacherProfile } from '@/lib/types';
import { ChangePasswordCard } from '@/components/change-password-card';

function TeacherSettingsForm({
  teacherProfile,
  onSave,
}: {
  teacherProfile: TeacherProfile;
  onSave: (patch: Partial<TeacherProfile>) => void;
}) {
  const [fullName, setFullName] = useState(teacherProfile.fullName);
  const [designation, setDesignation] = useState(teacherProfile.designation);
  const [institution, setInstitution] = useState(teacherProfile.institution);
  const [department, setDepartment] = useState(teacherProfile.department);
  const [defaultRandomizeQuestions, setDefaultRandomizeQuestions] = useState(
    teacherProfile.defaultRandomizeQuestions
  );
  const [defaultAutoSubmit, setDefaultAutoSubmit] = useState(
    teacherProfile.defaultAutoSubmit
  );
  const [emailSummaryOnComplete, setEmailSummaryOnComplete] = useState(
    teacherProfile.emailSummaryOnComplete
  );
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = () => {
    onSave({
      fullName,
      designation,
      institution,
      department,
      defaultRandomizeQuestions,
      defaultAutoSubmit,
      emailSummaryOnComplete,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <>
      {savedNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Settings saved and applied across the portal.</span>
        </div>
      )}

      {/* Profile & Institution */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-title text-base font-semibold text-on-surface">
          Profile &amp; Institution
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
            <span className="font-label text-xs font-medium text-on-surface">Designation</span>
            <input
              type="text"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Institution</span>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-medium text-on-surface">Department</span>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
            />
          </label>
        </div>
      </section>

      {/* Examination Defaults */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-title text-base font-semibold text-on-surface">
          Examination Defaults
        </h2>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Randomize question order by default
          </span>
          <input
            type="checkbox"
            checked={defaultRandomizeQuestions}
            onChange={(e) => setDefaultRandomizeQuestions(e.target.checked)}
            className="rounded text-primary focus:ring-primary border-outline"
          />
        </label>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Auto-submit examinations when time expires
          </span>
          <input
            type="checkbox"
            checked={defaultAutoSubmit}
            onChange={(e) => setDefaultAutoSubmit(e.target.checked)}
            className="rounded text-primary focus:ring-primary border-outline"
          />
        </label>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Email summary when all students submit
          </span>
          <input
            type="checkbox"
            checked={emailSummaryOnComplete}
            onChange={(e) => setEmailSummaryOnComplete(e.target.checked)}
            className="rounded text-primary focus:ring-primary border-outline"
          />
        </label>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSave}
          className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
        >
          Save Settings
        </button>
      </div>
    </>
  );
}

export default function TeacherSettingsPage() {
  const { hydrated, teacherProfile, updateTeacherProfile } = usePariksharthi();

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface">Teacher Settings</h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Manage your profile, institution details, security, and default examination rules.
        </p>
      </header>

      <TeacherSettingsForm
        key={hydrated ? 'hydrated' : 'ssr'}
        teacherProfile={teacherProfile}
        onSave={updateTeacherProfile}
      />

      <ChangePasswordCard />
    </main>
  );
}
