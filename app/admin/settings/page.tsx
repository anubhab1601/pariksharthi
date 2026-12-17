'use client';

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { PlatformSettings } from '@/lib/types';
import { ChangePasswordCard } from '@/components/change-password-card';

function PlatformSettingsForm({
  initialSettings,
  onSave,
}: {
  initialSettings: PlatformSettings;
  onSave: (next: PlatformSettings) => void;
}) {
  const [requireDomain, setRequireDomain] = useState(initialSettings.requireInstitutionalDomain);
  const [enforceTimeout, setEnforceTimeout] = useState(initialSettings.enforceSessionTimeout);
  const [enableAi, setEnableAi] = useState(initialSettings.enableAiAssistantForFaculty);
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      requireInstitutionalDomain: requireDomain,
      enforceSessionTimeout: enforceTimeout,
      enableAiAssistantForFaculty: enableAi,
    });
    setSavedBanner(true);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {savedBanner && (
        <div
          role="status"
          className="p-3.5 rounded bg-success-container text-on-success-container text-xs font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Platform security and registration settings saved.</span>
        </div>
      )}

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-title text-base font-semibold text-on-surface">
          Registration &amp; Security Policies
        </h2>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Require institutional email domain for self-registration
          </span>
          <input
            type="checkbox"
            checked={requireDomain}
            onChange={(e) => {
              setRequireDomain(e.target.checked);
              setSavedBanner(false);
            }}
            className="rounded text-primary focus:ring-primary border-outline w-4 h-4"
          />
        </label>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Enforce session timeout after 30 minutes of inactivity
          </span>
          <input
            type="checkbox"
            checked={enforceTimeout}
            onChange={(e) => {
              setEnforceTimeout(e.target.checked);
              setSavedBanner(false);
            }}
            className="rounded text-primary focus:ring-primary border-outline w-4 h-4"
          />
        </label>
        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span className="font-body text-sm text-on-surface">
            Enable AI Question Assistant for verified faculty
          </span>
          <input
            type="checkbox"
            checked={enableAi}
            onChange={(e) => {
              setEnableAi(e.target.checked);
              setSavedBanner(false);
            }}
            className="rounded text-primary focus:ring-primary border-outline w-4 h-4"
          />
        </label>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
        >
          Save Platform Settings
        </button>
      </div>
    </form>
  );
}

export default function AdminPlatformSettingsPage() {
  const { platformSettings, updatePlatformSettings, hydrated } = usePariksharthi();

  const formKey = `${hydrated}-${platformSettings.requireInstitutionalDomain}-${platformSettings.enforceSessionTimeout}-${platformSettings.enableAiAssistantForFaculty}`;

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight">
          Platform Settings
        </h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Configure global registration, examination defaults, and institutional security policies.
        </p>
      </header>

      <PlatformSettingsForm
        key={formKey}
        initialSettings={platformSettings}
        onSave={updatePlatformSettings}
      />

      <ChangePasswordCard />
    </main>
  );
}
