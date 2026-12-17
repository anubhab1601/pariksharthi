'use client';

import React from 'react';
import Link from 'next/link';
import { CloudCheck, Clock, ShieldCheck, ArrowRight } from 'lucide-react';

export default function StudentHelpPage() {
  return (
    <main className="flex-1 p-6 lg:p-8 max-w-4xl w-full mx-auto flex flex-col gap-6">
      <header>
        <h1 className="font-headline text-3xl font-bold text-on-surface">Help &amp; Support</h1>
        <p className="font-body text-sm text-on-surface-variant mt-1">
          Guidelines for reliable examination sessions, auto-save recovery, and academic support.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
          <CloudCheck className="w-5 h-5 text-success" aria-hidden="true" />
          <h2 className="font-title text-sm font-semibold text-on-surface">
            Continuous Auto-Save
          </h2>
          <p className="font-body text-xs text-on-surface-variant leading-relaxed">
            Every option change and review bookmark saves immediately. If Wi-Fi drops, reload once
            reconnected to resume cleanly.
          </p>
        </article>
        <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
          <Clock className="w-5 h-5 text-primary" aria-hidden="true" />
          <h2 className="font-title text-sm font-semibold text-on-surface">
            Automatic Submission
          </h2>
          <p className="font-body text-xs text-on-surface-variant leading-relaxed">
            When the countdown timer reaches 00:00:00, all saved responses are automatically
            submitted and a receipt ID is issued.
          </p>
        </article>
        <article className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 flex flex-col gap-2">
          <ShieldCheck className="w-5 h-5 text-secondary" aria-hidden="true" />
          <h2 className="font-title text-sm font-semibold text-on-surface">
            Integrity Guidelines
          </h2>
          <p className="font-body text-xs text-on-surface-variant leading-relaxed">
            Keep the examination tab focused throughout your attempt. Brief accidental switches log
            calmly without abruptly locking you out.
          </p>
        </article>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-title text-base font-semibold text-on-surface">
            Need help from your department coordinator?
          </h2>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Contact admissions-support@pariksharthi.edu or send an inquiry via our support form.
          </p>
        </div>
        <Link
          href="/about"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:opacity-95 shrink-0 whitespace-nowrap"
        >
          <span>Contact Support</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </section>
    </main>
  );
}
