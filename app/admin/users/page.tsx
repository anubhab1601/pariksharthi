'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search, UserPlus, X, KeyRound, Eye, EyeOff, Trash2, UserCheck } from 'lucide-react';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import type { PublicAuthUser } from '@/lib/auth-backend';

const ADMIN_DIRECTORY_CACHE_KEY = 'pariksharthi_admin_directory_cache_v1';

function readCachedDirectory(): PublicAuthUser[] {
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

function writeCachedDirectory(list: PublicAuthUser[]): PublicAuthUser[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADMIN_DIRECTORY_CACHE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }
  return list;
}

function mergeCachedDirectory(serverUsers: PublicAuthUser[]): PublicAuthUser[] {
  const byEmail = new Map<string, PublicAuthUser>();
  for (const cached of readCachedDirectory()) {
    if (cached && typeof cached.email === 'string') {
      byEmail.set(cached.email.trim().toLowerCase(), cached);
    }
  }
  for (const u of serverUsers) {
    byEmail.set(u.email.trim().toLowerCase(), u);
  }
  return writeCachedDirectory(
    Array.from(byEmail.values()).sort((a, b) => b.createdAt - a.createdAt)
  );
}

const CGU_DOMAIN_REGEX = /^[a-z0-9._%+-]+@cgu-odisha\.ac\.in$/i;

export default function AdminUsersPage() {
  const { authToken, authReady } = useFirebase();

  const [users, setUsers] = useState<PublicAuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'teacher' | 'student'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add Faculty Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [facultyName, setFacultyName] = useState('');
  const [facultyEmail, setFacultyEmail] = useState('');
  const [facultyDept, setFacultyDept] = useState('Computer Science & Engineering');
  const [facultyPassword, setFacultyPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset Password Inline Modal
  const [resetTarget, setResetTarget] = useState<PublicAuthUser | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    void (async () => {
      const cachedTeachers = readCachedDirectory().filter((u) => u.role === 'teacher');
      if (cachedTeachers.length > 0) {
        const syncRes = await safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ entries: cachedTeachers }),
        });
        if (!active) return;
        if (syncRes.ok && Array.isArray(syncRes.data?.users)) {
          setUsers(mergeCachedDirectory(syncRes.data.users));
          setLoading(false);
          return;
        }
      }

      const { ok, data } = await safeFetchJson<{ users?: PublicAuthUser[] }>('/api/admin/users', {
        cache: 'no-store',
        credentials: 'include',
        headers,
      });
      if (!active) return;
      if (ok && Array.isArray(data?.users)) {
        setUsers(mergeCachedDirectory(data.users));
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [authReady, authToken]);

  const facultyCount = users.filter((u) => u.role === 'teacher').length;
  const studentCount = users.filter((u) => u.role === 'student').length;

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((user) => {
      const matchesRole = roleFilter === 'all' || user.role === roleFilter;
      const matchesQuery =
        !q ||
        user.name.toLowerCase().includes(q) ||
        user.email.toLowerCase().includes(q) ||
        (user.department || '').toLowerCase().includes(q) ||
        (user.registrationNumber || '').toLowerCase().includes(q);
      return matchesRole && matchesQuery;
    });
  }, [users, query, roleFilter]);

  const handleAddFaculty = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanName = facultyName.trim();
    const cleanEmail = facultyEmail.trim().toLowerCase();
    if (cleanName.length < 2) {
      setInviteError('Please enter the faculty member’s full name.');
      return;
    }
    if (!CGU_DOMAIN_REGEX.test(cleanEmail)) {
      setInviteError('CGU Mail ID must end with @cgu-odisha.ac.in.');
      return;
    }
    if (facultyPassword.length < 8) {
      setInviteError('Assigned password must be at least 8 characters long.');
      return;
    }

    setInviteError(null);
    setSubmitting(true);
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
          department: facultyDept.trim() || 'Computer Science & Engineering',
          password: facultyPassword,
        }),
      });

      if (!ok || !data?.faculty) {
        setInviteError(error || data?.error || 'Unable to add faculty.');
        return;
      }

      setUsers((prev) => mergeCachedDirectory([data.faculty!, ...prev]));
      setStatusMessage(`Added faculty account for ${cleanName} (${cleanEmail}).`);
      setFacultyName('');
      setFacultyEmail('');
      setFacultyPassword('');
      setModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchRole = async (user: PublicAuthUser) => {
    const nextRole = user.role === 'teacher' ? 'student' : 'teacher';
    const { ok, data } = await safeFetchJson<{ user?: PublicAuthUser }>('/api/admin/faculty', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        userId: user.id,
        action: 'set_role',
        role: nextRole,
      }),
    });
    if (ok && data?.user) {
      setUsers((prev) => writeCachedDirectory(prev.map((u) => (u.id === user.id ? data.user! : u))));
      setStatusMessage(
        `${user.name} updated to ${nextRole === 'teacher' ? 'Faculty' : 'Student'}.`
      );
    }
  };

  const handleToggleStatus = async (user: PublicAuthUser) => {
    const { ok, data } = await safeFetchJson<{ user?: PublicAuthUser }>('/api/admin/faculty', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ userId: user.id, action: 'toggle_status' }),
    });
    if (ok && data?.user) {
      setUsers((prev) => writeCachedDirectory(prev.map((u) => (u.id === user.id ? data.user! : u))));
      setStatusMessage(
        `${user.name} account ${data.user.status === 'Active' ? 'reactivated' : 'deactivated'}.`
      );
    }
  };

  const handleDeleteUser = async (user: PublicAuthUser) => {
    const { ok } = await safeFetchJson<{ deletedUserId?: string }>('/api/admin/faculty', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ userId: user.id, action: 'delete_user' }),
    });
    if (ok) {
      setUsers((prev) => writeCachedDirectory(prev.filter((u) => u.id !== user.id)));
      setStatusMessage(`Removed account for ${user.name} (${user.email}).`);
    }
    setConfirmDeleteId(null);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordVal.length < 8) {
      setResetError('New password must be at least 8 characters long.');
      return;
    }
    setResetError(null);
    const { ok, data, error } = await safeFetchJson<{ user?: PublicAuthUser; error?: string }>(
      '/api/admin/faculty',
      {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          userId: resetTarget.id,
          action: 'reset_password',
          newPassword: resetPasswordVal,
        }),
      }
    );
    if (!ok || !data?.user) {
      setResetError(error || data?.error || 'Unable to reset password.');
      return;
    }
    setStatusMessage(`Password updated for ${resetTarget.name} (${resetTarget.email}).`);
    setResetTarget(null);
    setResetPasswordVal('');
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight">
            Faculty &amp; Student Directory
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Add faculty with CGU Mail IDs, manage registered students, and reset passwords.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setInviteError(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span>Add Faculty</span>
        </button>
      </header>

      {statusMessage && (
        <div
          role="status"
          className="p-3.5 rounded bg-success-container text-on-success-container text-xs font-medium flex items-center justify-between gap-4"
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="underline font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-7 relative flex items-center">
          <Search
            aria-hidden="true"
            className="w-4 h-4 text-on-surface-variant absolute left-3.5 pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, CGU mail ID, or registration number..."
            aria-label="Search users"
            className="w-full pl-10 pr-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          />
        </div>
        <div className="md:col-span-5">
          <select
            aria-label="Role Filter"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | 'teacher' | 'student')}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          >
            <option value="all">All Accounts ({users.length})</option>
            <option value="teacher">Faculty ({facultyCount})</option>
            <option value="student">Students ({studentCount})</option>
          </select>
        </div>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-on-surface-variant">Loading accounts...</div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-3">
            <p className="font-title text-base font-semibold text-on-surface">
              No accounts found
            </p>
            <p className="font-body text-xs text-on-surface-variant max-w-sm">
              Add a faculty member above or wait for students to register with their
              @cgu-odisha.ac.in email.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    User
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Role
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Reg. No. / Department
                  </th>
                  <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Status
                  </th>
                  <th className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {filteredUsers.map((user) => (
                  <tr key={user.id}>
                    <td className="px-5 py-4">
                      <p className="font-body text-sm text-on-surface font-medium">{user.name}</p>
                      <p className="font-body text-xs text-on-surface-variant">{user.email}</p>
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface">
                      {user.role === 'teacher' ? 'Faculty' : 'Student'}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface-variant">
                      {user.role === 'student'
                        ? user.registrationNumber || '—'
                        : user.department || 'General'}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`px-2.5 py-0.5 rounded font-label text-xs font-medium ${
                          user.status === 'Active'
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {user.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleSwitchRole(user)}
                        className="font-label text-xs font-medium text-secondary hover:underline inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3 h-3" />
                        {user.role === 'teacher' ? 'Make Student' : 'Make Faculty'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(user);
                          setResetPasswordVal('');
                          setResetError(null);
                        }}
                        className="font-label text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        Reset Password
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(user)}
                        className={`font-label text-xs font-medium hover:underline ${
                          user.status === 'Active' ? 'text-error' : 'text-primary'
                        }`}
                      >
                        {user.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                      </button>
                      {confirmDeleteId === user.id ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteUser(user)}
                            className="font-label text-xs font-semibold text-error hover:underline"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="font-label text-xs text-on-surface-variant hover:underline"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(user.id)}
                          className="font-label text-xs font-medium text-on-surface-variant hover:text-error inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-faculty-title"
          className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg max-w-md w-full p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <h2
                id="add-faculty-title"
                className="font-headline text-lg font-semibold text-on-surface"
              >
                Add Faculty Account
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded border border-outline-variant inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inviteError && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
              >
                {inviteError}
              </div>
            )}

            <form onSubmit={handleAddFaculty} className="flex flex-col gap-4">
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
                  className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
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
                  className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">Department</span>
                <input
                  type="text"
                  value={facultyDept}
                  onChange={(e) => setFacultyDept(e.target.value)}
                  className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Assign Password
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={facultyPassword}
                    onChange={(e) => setFacultyPassword(e.target.value)}
                    placeholder="Min. 8 characters"
                    className="w-full pl-3.5 pr-10 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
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

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-60"
                >
                  {submitting ? 'Adding...' : 'Add Faculty'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-title"
          className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2
                id="reset-pw-title"
                className="font-headline text-lg font-semibold text-on-surface"
              >
                Reset Password
              </h2>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close modal"
                className="w-8 h-8 rounded border border-outline-variant inline-flex items-center justify-center text-on-surface-variant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="font-body text-xs text-on-surface-variant">
              Assign a new password for <span className="font-medium">{resetTarget.name}</span> (
              {resetTarget.email}).
            </p>
            {resetError && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
              >
                {resetError}
              </div>
            )}
            <form onSubmit={handleResetPassword} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">New Password</span>
                <input
                  type="password"
                  required
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded border border-outline-variant font-label text-sm font-medium text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
                >
                  Save New Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
