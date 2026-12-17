'use client';

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PublicFooter, PublicHeader } from '@/components/public-header';

export default function AboutPage() {
  const [fullName, setFullName] = useState('');
  const [institution, setInstitution] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !institution.trim() || !email.trim() || !message.trim()) {
      setErrorMsg('Please complete all fields before sending your inquiry.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg('Please enter a valid institutional email address.');
      return;
    }
    setErrorMsg(null);
    setSubmittedEmail(email.trim());
    setFullName('');
    setInstitution('');
    setEmail('');
    setMessage('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-container-lowest text-on-surface">
      <PublicHeader />

      <main className="flex-1 bg-surface py-16">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-6 flex flex-col gap-5">
            <p className="font-label text-xs font-medium text-primary">About PARIKSHARTHI</p>
            <h1 className="font-display text-3xl md:text-[44px] md:leading-[52px] font-bold tracking-tight text-on-surface text-balance">
              An integrity-first examination platform for modern institutions
            </h1>
            <p className="font-body text-base text-on-surface-variant leading-relaxed">
              PARIKSHARTHI was designed to make online assessments dependable for colleges,
              universities, faculty, and students. We prioritize transparent examination rules, calm
              interfaces, and recoverable sessions over intrusive gimmicks.
            </p>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-2">
              <h2 className="font-title text-base font-semibold text-on-surface">
                Institutional Onboarding Support
              </h2>
              <p className="font-body text-sm text-on-surface-variant">
                Email: admissions-support@pariksharthi.edu · Mon–Sat, 9:00 AM – 6:00 PM IST
              </p>
            </div>
          </div>

          <section className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-5">
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Contact Our Academic Team
            </h2>

            {submittedEmail && (
              <div
                role="status"
                className="p-3.5 rounded bg-success-container text-on-success-container flex items-start gap-2.5 text-sm"
              >
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Inquiry received. Our institutional onboarding team will reply to{' '}
                  <span className="font-semibold">{submittedEmail}</span> within one business day.
                </span>
              </div>
            )}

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
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Kavita Nair"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Institution Name
                </span>
                <input
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="National Institute of Engineering"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Official Email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="kavita.nair@nie.ac.in"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">Message</span>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us about your department size and examination requirements..."
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <button
                type="submit"
                className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
              >
                Send Inquiry
              </button>
            </form>
          </section>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
