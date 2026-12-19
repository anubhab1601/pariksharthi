'use client';

import React, { useState } from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import { PlatformSettings } from '@/lib/types';
import { ChangePasswordCard } from '@/components/change-password-card';

function DatabaseCleanupCard() {
  const { authToken } = useFirebase();
  const [clearing, setClearing] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);

  const handleClearCompleted = async () => {
    setClearing(true);
    setCleanupNotice(null);
    setCleanupError(null);
    try {
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const res = await safeFetchJson<{
        ok?: boolean;
        deletedCount?: number;
        clearedAttempts?: number;
        error?: string;
      }>('/api/sessions?scope=completed', {
        method: 'DELETE',
        headers,
      });
      if (!res.ok || !res.data?.ok) {
        setCleanupError(res.error || 'Unable to clear completed session data.');
        return;
      }
      const sessionsCleared = res.data.deletedCount ?? 0;
      const attemptsCleared = res.data.clearedAttempts ?? 0;
      setCleanupNotice(
        sessionsCleared > 0
          ? `Cleared ${sessionsCleared} ended classroom session${sessionsCleared === 1 ? '' : 's'} (${attemptsCleared} attempt record${attemptsCleared === 1 ? '' : 's'}) from shared storage.`
          : 'Shared storage is already clean—no ended classroom sessions pending removal.'
      );
      window.dispatchEvent(new Event('pariksharthi:sessions-changed'));
    } finally {
      setClearing(false);
    }
  };

  return (
    <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-title text-base font-semibold text-on-surface">
            Shared Database &amp; Cache Maintenance
          </h2>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Ended classroom sessions and student attempt caches automatically expire after 24 hours (and empty test sessions are removed immediately) to keep storage well under free-tier limits. Registered student and faculty accounts are always preserved.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearCompleted}
          disabled={clearing}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-60 shrink-0 whitespace-nowrap"
        >
          <Trash2 className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
          <span>{clearing ? 'Clearing...' : 'Clear Ended Exam Data'}</span>
        </button>
      </div>

      {cleanupNotice && (
        <div
          role="status"
          className="p-3 rounded bg-success-container text-on-success-container text-xs font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{cleanupNotice}</span>
        </div>
      )}

      {cleanupError && (
        <div
          role="alert"
          className="p-3 rounded border border-error/25 bg-error-container text-on-error-container text-xs font-medium"
        >
          {cleanupError}
        </div>
      )}
    </section>
  );
}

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

      <DatabaseCleanupCard />

      <ChangePasswordCard />
    </main>
  );
}
