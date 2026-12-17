'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GraduationCap } from 'lucide-react';

export function PublicHeader() {
  const pathname = usePathname();

  const navLinks = [
    { label: 'Features', href: '/features' },
    { label: 'How It Works', href: '/#how-it-works' },
    { label: 'About', href: '/about' },
    { label: 'Login', href: '/login' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-surface-container-lowest/95 backdrop-blur border-b border-outline-variant">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-lg font-bold text-on-surface tracking-tight">
            PARIKSHARTHI
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
          {navLinks.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`font-label text-sm font-medium transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
                  active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <Link
            href="/register"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 whitespace-nowrap shrink-0"
          >
            Get Started
          </Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="bg-surface-container-lowest border-t border-outline-variant py-8">
      <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4">
        <span className="font-headline text-sm font-semibold text-on-surface">
          PARIKSHARTHI · Smarter Examinations. Fairer Assessments.
        </span>
        <div className="flex flex-wrap items-center gap-5 font-body text-xs text-on-surface-variant">
          <Link href="/features" className="hover:text-on-surface">
            Features
          </Link>
          <Link href="/about" className="hover:text-on-surface">
            About &amp; Contact
          </Link>
          <Link href="/admin" className="hover:text-on-surface">
            Admin Portal
          </Link>
          <Link href="/system-states" className="hover:text-on-surface">
            System States
          </Link>
          <Link href="/login" className="hover:text-on-surface">
            Portal Sign In
          </Link>
        </div>
      </div>
    </footer>
  );
}
