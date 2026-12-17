'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  UserPlus,
  Eye,
  EyeOff,
  CheckCircle2,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import type { PublicAuthUser } from '@/lib/auth-backend';
import type { PublicClassroomSession } from '@/lib/types';

const ADMIN_DIRECTORY_CACHE_KEY = 'pariksharthi_admin_directory_cache_v1';

function readCachedAdminDirectory(): PublicAuthUser[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ADMIN_DIRECTORY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PublicAuthUser[]) : [];
  } catch {
    return [];
  }
}

function mergeAndCacheAdminDirectory(serverUsers: PublicAuthUser[]): PublicAuthUser[] {
  const byEmail = new Map<string, PublicAuthUser>();
  for (const cached of readCachedAdminDirectory()) {
    if (cached && typeof cached.email === 'string') {
      byEmail.set(cached.email.trim().toLowerCase(), cached);
    }
  }
  for (const user of serverUsers) {
    byEmail.set(user.email.trim().toLowerCase(), user);
  }
  const merged = Array.from(byEmail.values()).sort((a, b) => b.createdAt - a.createdAt);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADMIN_DIRECTORY_CACHE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota errors
    }
  }
  return merged;
}

const CGU_DOMAIN_REGEX = /^[a-z0-9._%+-]+@cgu-odisha\.ac\.in$/i;

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
  const bytes = new Uint8Array(12);
  if (typeof window !== 'undefined' && window.crypto) {
    window.crypto.getRandomValues(bytes);
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export default function AdminDashboardPage() {
  const { authUser, authToken, authReady } = useFirebase();

  const [managedUsers, setManagedUsers] = useState<PublicAuthUser[]>([]);
  const [serverSessions, setServerSessions] = useState<PublicClassroomSession[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [directoryTab, setDirectoryTab] = useState<'faculty' | 'students'>('faculty');

  // Add Faculty Form
  const [facultyName, setFacultyName] = useState('');
  const [facultyEmail, setFacultyEmail] = useState('');
  const [facultyDept, setFacultyDept] = useState('Computer Science & Engineering');
  const [facultyPassword, setFacultyPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const loadManagedUsers = useCallback(async () => {
    setLoadingUsers(true);
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const cachedTeachers = readCachedAdminDirectory().filter((u) => u.role === 'teacher');
    const usersPromise =
      cachedTeachers.length > 0
        ? safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ entries: cachedTeachers }),
          })
        : safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
            cache: 'no-store',
            credentials: 'include',
            headers,
          });

    const [usersRes, sessionsRes] = await Promise.all([
      usersPromise,
      safeFetchJson<{ sessions?: PublicClassroomSession[] }>('/api/sessions', {
        cache: 'no-store',
        credentials: 'include',
        headers,
      }),
    ]);
    if (usersRes.ok && Array.isArray(usersRes.data?.users)) {
      setManagedUsers(mergeAndCacheAdminDirectory(usersRes.data.users));
    }
    if (sessionsRes.ok && Array.isArray(sessionsRes.data?.sessions)) {
      setServerSessions(sessionsRes.data.sessions);
    }
    setLoadingUsers(false);
  }, [authToken]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const cachedTeachers = readCachedAdminDirectory().filter((u) => u.role === 'teacher');
    void (async () => {
      const usersPromise =
        cachedTeachers.length > 0
          ? safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', ...headers },
              body: JSON.stringify({ entries: cachedTeachers }),
            })
          : safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
              cache: 'no-store',
              credentials: 'include',
              headers,
            });
      const [usersRes, sessionsRes] = await Promise.all([
        usersPromise,
        safeFetchJson<{ sessions?: PublicClassroomSession[] }>('/api/sessions', {
          cache: 'no-store',
          credentials: 'include',
          headers,
        }),
      ]);
      if (!active) return;
      if (usersRes.ok && Array.isArray(usersRes.data?.users)) {
        setManagedUsers(mergeAndCacheAdminDirectory(usersRes.data.users));
      }
      if (sessionsRes.ok && Array.isArray(sessionsRes.data?.sessions)) {
        setServerSessions(sessionsRes.data.sessions);
      }
      setLoadingUsers(false);
    })();
    return () => {
      active = false;
    };
  }, [authReady, authToken]);

  const facultyList = managedUsers.filter((u) => u.role === 'teacher');
  const studentList = managedUsers.filter((u) => u.role === 'student');
  const liveCount = serverSessions.filter((s) => s.status === 'Live').length;

  const handleAddFaculty = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanName = facultyName.trim();
    const cleanEmail = facultyEmail.trim().toLowerCase();
    const cleanDept = facultyDept.trim() || 'Computer Science & Engineering';

    if (cleanName.length < 2) {
      setFormError('Please enter the faculty member’s full name.');
      return;
    }
    if (!CGU_DOMAIN_REGEX.test(cleanEmail)) {
      setFormError(
        'Faculty CGU Mail ID must end with @cgu-odisha.ac.in (e.g. university_mail@cgu-odisha.ac.in).'
      );
      return;
    }
    if (facultyPassword.length < 8) {
      setFormError('Assigned password must be at least 8 characters long.');
      return;
    }

    setFormError(null);
    setFormSuccess(null);
    setCreating(true);

    try {
      const { ok, data, error } = await safeFetchJson<{
        faculty?: PublicAuthUser;
        error?: string;
      }>('/api/admin/faculty', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          department: cleanDept,
          password: facultyPassword,
        }),
      });

      if (!ok || !data?.faculty) {
        setFormError(error || data?.error || 'Unable to add faculty account.');
        return;
      }

      setManagedUsers((prev) => mergeAndCacheAdminDirectory([data.faculty!, ...prev]));
      setFormSuccess(
        `Faculty account created for ${cleanName} (${cleanEmail}). They can now sign in and update their password anytime.`
      );
      setFacultyName('');
      setFacultyEmail('');
      setFacultyPassword('');
    } catch {
      setFormError('Unable to create faculty account right now.');
    } finally {
      setCreating(false);
    }
  };

  const handlePromoteToFaculty = async (stu: PublicAuthUser) => {
    const { ok, data } = await safeFetchJson<{ user?: PublicAuthUser }>('/api/admin/faculty', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        userId: stu.id,
        action: 'set_role',
        role: 'teacher',
      }),
    });
    if (ok && data?.user) {
      setManagedUsers((prev) =>
        mergeAndCacheAdminDirectory(prev.map((u) => (u.id === stu.id ? data.user! : u)))
      );
      setFormSuccess(`${stu.name} (${stu.email}) switched to Faculty role.`);
    }
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight">
            Administrator Dashboard
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            C. V. Raman Global University · Provision faculty accounts and manage institutional
            access.
          </p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <Link
            href="/admin/users"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
          >
            <span>All Faculty &amp; Students</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <section aria-label="Platform Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs font-medium text-on-surface-variant">
            Faculty Accounts
          </p>
          <p className="font-headline text-2xl font-semibold text-primary tabular-nums mt-1">
            {facultyList.length}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs font-medium text-on-surface-variant">
            Registered Students
          </p>
          <p className="font-headline text-2xl font-semibold text-secondary tabular-nums mt-1">
            {studentList.length}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs font-medium text-on-surface-variant">
            Total Examinations
          </p>
          <p className="font-headline text-2xl font-semibold text-on-surface tabular-nums mt-1">
            {serverSessions.length}
          </p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4">
          <p className="font-label text-xs font-medium text-on-surface-variant">Live Now</p>
          <p className="font-headline text-2xl font-semibold text-success tabular-nums mt-1">
            {liveCount}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add Faculty Form */}
        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded bg-primary-container text-on-primary-container inline-flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-title text-base font-semibold text-on-surface">
                Add Faculty Member
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Assign a CGU Mail ID and initial login password
              </p>
            </div>
          </div>

          {formSuccess && (
            <div
              role="status"
              className="p-3 rounded bg-success-container text-on-success-container text-xs font-medium flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{formSuccess}</span>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
            >
              {formError}
            </div>
          )}

          <form onSubmit={handleAddFaculty} className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">
                Faculty Full Name
              </span>
              <input
                type="text"
                required
                value={facultyName}
                onChange={(e) => setFacultyName(e.target.value)}
                placeholder="e.g. Prof. Subrat Mohanty"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">CGU Mail ID</span>
              <input
                type="email"
                required
                value={facultyEmail}
                onChange={(e) => setFacultyEmail(e.target.value)}
                placeholder="university_mail@cgu-odisha.ac.in"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
              />
              <span className="font-body text-[11px] text-on-surface-variant">
                Must end with @cgu-odisha.ac.in
              </span>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-medium text-on-surface">Department</span>
              <input
                type="text"
                value={facultyDept}
                onChange={(e) => setFacultyDept(e.target.value)}
                placeholder="Computer Science & Engineering"
                className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-xs font-medium text-on-surface">
                  Assign Initial Password
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFacultyPassword(generateStrongPassword());
                    setShowPassword(true);
                  }}
                  className="font-label text-[11px] font-medium text-primary hover:underline inline-flex items-center gap-1"
                >
                  <KeyRound className="w-3 h-3" />
                  Generate
                </button>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={facultyPassword}
                  onChange={(e) => setFacultyPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 text-on-surface-variant hover:text-on-surface"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60 mt-1"
            >
              {creating ? 'Adding Faculty...' : 'Add Faculty Account'}
            </button>
          </form>
        </section>

        {/* Provisioned Faculties & Registered Students */}
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDirectoryTab('faculty')}
                className={`px-3.5 py-1.5 rounded font-label text-xs font-medium transition-colors ${
                  directoryTab === 'faculty'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Faculty Accounts ({facultyList.length})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryTab('students')}
                className={`px-3.5 py-1.5 rounded font-label text-xs font-medium transition-colors ${
                  directoryTab === 'students'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Registered Students ({studentList.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => void loadManagedUsers()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant font-label text-xs text-on-surface hover:bg-surface-container-low"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>

          {!authReady || loadingUsers ? (
            <p className="font-body text-xs text-on-surface-variant py-6 text-center">
              Loading directory...
            </p>
          ) : authUser && authUser.role !== 'admin' ? (
            <div className="p-8 rounded bg-surface border border-outline-variant text-center flex flex-col items-center gap-2">
              <p className="font-title text-sm font-semibold text-on-surface">
                Administrator login required
              </p>
              <Link
                href="/login"
                className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-medium"
              >
                Sign in as Administrator
              </Link>
            </div>
          ) : directoryTab === 'faculty' ? (
            facultyList.length === 0 ? (
              <div className="p-8 rounded bg-surface border border-outline-variant text-center flex flex-col gap-1.5">
                <p className="font-title text-sm font-semibold text-on-surface">
                  No faculty accounts added yet
                </p>
                <p className="font-body text-xs text-on-surface-variant">
                  Use the Add Faculty Member form on the left to add faculty with their
                  @cgu-odisha.ac.in email and password.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-outline-variant rounded">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-container-low border-b border-outline-variant">
                    <tr>
                      <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                        Faculty
                      </th>
                      <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                        Department
                      </th>
                      <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {facultyList.map((fac) => (
                      <tr key={fac.id}>
                        <td className="px-4 py-3">
                          <p className="font-body text-sm font-medium text-on-surface">
                            {fac.name}
                          </p>
                          <p className="font-body text-xs text-on-surface-variant">{fac.email}</p>
                        </td>
                        <td className="px-4 py-3 font-body text-xs text-on-surface-variant">
                          {fac.department || 'General'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                              fac.status === 'Active'
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-error-container text-on-error-container'
                            }`}
                          >
                            {fac.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : studentList.length === 0 ? (
            <div className="p-8 rounded bg-surface border border-outline-variant text-center flex flex-col gap-1.5">
              <p className="font-title text-sm font-semibold text-on-surface">
                No students registered yet
              </p>
              <p className="font-body text-xs text-on-surface-variant">
                Students who register with their @cgu-odisha.ac.in mail ID and university
                registration number appear here automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-outline-variant rounded">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Student
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Registration No.
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant">
                      Status
                    </th>
                    <th className="px-4 py-3 font-label text-xs font-medium text-on-surface-variant text-right">
                      Role
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {studentList.map((stu) => (
                    <tr key={stu.id}>
                      <td className="px-4 py-3">
                        <p className="font-body text-sm font-medium text-on-surface">{stu.name}</p>
                        <p className="font-body text-xs text-on-surface-variant">{stu.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">
                        {stu.registrationNumber || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                            stu.status === 'Active'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-error-container text-on-error-container'
                          }`}
                        >
                          {stu.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handlePromoteToFaculty(stu)}
                          className="font-label text-xs font-medium text-primary hover:underline"
                        >
                          Make Faculty
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
