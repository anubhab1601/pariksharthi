import type { Metadata } from 'next';
import './globals.css';
import { PariksharthiProvider } from '@/lib/pariksharthi-store';
import { FirebaseProvider } from '@/components/firebase-provider';
import { ErrorBoundary } from '@/components/error-boundary';

export const metadata: Metadata = {
  title: 'PARIKSHARTHI — Smarter Examinations. Fairer Assessments.',
  description:
    'PARIKSHARTHI is an integrity-first online examination platform built for colleges, universities, teachers, and students.',
  openGraph: {
    title: 'PARIKSHARTHI — Smarter Examinations. Fairer Assessments.',
    description:
      'Integrity-first online examination platform with structured exam builder, AI question assistant, calm live monitoring, and reliable auto-save.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PARIKSHARTHI — Smarter Examinations. Fairer Assessments.',
    description:
      'Integrity-first online examination platform built for academic teams.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-surface text-on-surface font-body antialiased" suppressHydrationWarning>
        <ErrorBoundary>
          <FirebaseProvider>
            <PariksharthiProvider>{children}</PariksharthiProvider>
          </FirebaseProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
