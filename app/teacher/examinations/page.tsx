'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search, Eye, Edit3, Copy, Trash2, AlertTriangle, X } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { Examination, ExamStatus } from '@/lib/types';
import { LiveIndicatorBadge, StatusBadge } from '@/components/status-badge';
import { parseFlexibleDateMs } from '@/lib/date-sort';
import { safeFetchJson } from '@/lib/safe-fetch';

const TABS: Array<{ label: string; value: 'All' | ExamStatus }> = [
  { label: 'All', value: 'All' },
  { label: 'Draft', value: 'Draft' },
  { label: 'Scheduled', value: 'Scheduled' },
  { label: 'Live', value: 'Live' },
  { label: 'Completed', value: 'Completed' },
];

export default function MyExaminationsPage() {
  const router = useRouter();
  const { examinations, duplicateExamination, deleteExamination } = usePariksharthi();
  const { authToken } = useFirebase();

  const [activeTab, setActiveTab] = useState<'All' | ExamStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Examination | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const counts = useMemo(() => {
    return {
      All: examinations.length,
      Draft: examinations.filter((e) => e.status === 'Draft').length,
      Scheduled: examinations.filter((e) => e.status === 'Scheduled').length,
      Live: examinations.filter((e) => e.status === 'Live').length,
      Completed: examinations.filter((e) => e.status === 'Completed').length,
    };
  }, [examinations]);

  const subjects = useMemo(
    () => Array.from(new Set(examinations.map((e) => e.subject))),
    [examinations]
  );

  const filteredExams = useMemo(() => {
    return examinations
      .filter((exam) => {
        if (activeTab !== 'All' && exam.status !== activeTab) return false;
        if (statusFilter && exam.status !== statusFilter) return false;
        if (subjectFilter && exam.subject !== subjectFilter) return false;
        if (dateFilter && exam.isoDate !== dateFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          if (
            !exam.title.toLowerCase().includes(q) &&
            !exam.subjectCode.toLowerCase().includes(q) &&
            !exam.subject.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort(
        (a, b) =>
          parseFlexibleDateMs(b.isoDate, parseFlexibleDateMs(b.dateLabel, 0)) -
          parseFlexibleDateMs(a.isoDate, parseFlexibleDateMs(a.dateLabel, 0))
      );
  }, [examinations, activeTab, statusFilter, subjectFilter, dateFilter, searchQuery]);

  const handleDuplicate = (id: string, title: string) => {
    const copy = duplicateExamination(id);
    if (copy) {
      setNotice(`Duplicated "${title}" as Draft.`);
      window.setTimeout(() => setNotice(null), 3000);
    }
  };

  const openDeleteModal = (exam: Examination) => {
    setDeleteTarget(exam);
    setDeleteConfirmText('');
    setDeleteError(null);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConfirmText('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || deleting) return;
    if (deleteConfirmText.trim().toLowerCase() !== 'delete') {
      setDeleteError('Please type "delete" to confirm permanent deletion.');
      return;
    }

    setDeleting(true);
    setDeleteError(null);
    try {
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const params = new URLSearchParams({ examId: deleteTarget.id });
      if (deleteTarget.activeSessionId) {
        params.set('sessionId', deleteTarget.activeSessionId);
      }
      const delRes = await safeFetchJson<{ ok?: boolean; error?: string }>(
        `/api/sessions?${params.toString()}`,
        { method: 'DELETE', headers }
      );
      if (!delRes.ok) {
        setDeleteError(delRes.error || 'Unable to remove live examination session from server.');
        return;
      }
      const deletedId = deleteTarget.id;
      const removedTitle = deleteTarget.title;
      deleteExamination(deletedId);
      window.dispatchEvent(
        new CustomEvent('pariksharthi:sessions-changed', {
          detail: { fresh: true, deletedExamId: deletedId },
        })
      );
      setDeleteTarget(null);
      setDeleteConfirmText('');
      setNotice(`Permanently deleted "${removedTitle}".`);
      window.setTimeout(() => setNotice(null), 3500);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">My Examinations</h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Create, schedule, duplicate, and review all course examinations.
          </p>
        </div>
        <Link
          href="/teacher/examinations/create"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Create Examination</span>
        </Link>
      </header>

      {notice && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-primary/20 bg-primary-container text-on-primary-container text-sm font-medium"
        >
          {notice}
        </div>
      )}

      {/* Status Tabs */}
      <div
        className="border-b border-outline-variant flex items-center gap-2 overflow-x-auto"
        role="tablist"
        aria-label="Examination Status"
      >
        {TABS.map((tab) => {
          const isSelected = activeTab === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.value)}
              className={`px-4 py-2.5 border-b-2 font-label text-sm font-medium whitespace-nowrap transition-colors ${
                isSelected
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {tab.label} ({counts[tab.value]})
            </button>
          );
        })}
      </div>

      {/* Search & Filters Bar */}
      <section
        aria-label="Search and Filters"
        className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 grid grid-cols-1 md:grid-cols-12 gap-3"
      >
        <div className="md:col-span-5 relative flex items-center">
          <Search
            className="w-4 h-4 text-on-surface-variant absolute left-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search examinations by title or code..."
            className="w-full pl-10 pr-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
        </div>
        <div className="md:col-span-3">
          <select
            aria-label="Filter by Subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          >
            <option value="">All Subjects</option>
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="Live">Live</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Draft">Draft</option>
            <option value="Completed">Completed</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <input
            type="date"
            aria-label="Filter by Date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
        </div>
      </section>

      {/* Examinations Table */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        {filteredExams.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-3">
            <p className="font-title text-base font-semibold text-on-surface">
              No examinations match your filters
            </p>
            <p className="font-body text-sm text-on-surface-variant">
              Clear your search filters or create a new examination.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveTab('All');
                setSearchQuery('');
                setSubjectFilter('');
                setStatusFilter('');
                setDateFilter('');
              }}
              className="px-4 py-2 rounded border border-outline-variant text-sm font-medium hover:bg-surface-container-low"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th scope="col" className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Examination Title
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Subject
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Duration
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Marks
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Students
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {filteredExams.map((exam) => (
                  <tr key={exam.id} className="hover:bg-surface-container-low/50 transition-colors">
                    <td className="px-5 py-4 font-body text-sm font-medium text-on-surface">
                      <Link
                        href={`/teacher/examinations/${exam.id}`}
                        className="hover:text-primary transition-colors"
                      >
                        {exam.title}
                      </Link>
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface-variant whitespace-nowrap">
                      {exam.subjectCode}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                      {exam.dateLabel}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface text-right tabular-nums whitespace-nowrap">
                      {exam.durationMinutes} min
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface text-right tabular-nums">
                      {exam.totalMarks}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface text-right tabular-nums">
                      {exam.enrolledCount}
                    </td>
                    <td className="px-4 py-4">
                      {exam.status === 'Live' && <LiveIndicatorBadge label="Live" />}
                      {exam.status === 'Scheduled' && (
                        <StatusBadge tone="secondary" label="Scheduled" />
                      )}
                      {exam.status === 'Completed' && (
                        <StatusBadge tone="primary" label="Completed" />
                      )}
                      {exam.status === 'Draft' && <StatusBadge tone="neutral" label="Draft" />}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {exam.status === 'Completed' && (
                          <Link
                            href={`/teacher/results?examId=${encodeURIComponent(exam.id)}`}
                            className="font-label text-xs font-medium text-primary hover:underline mr-1 whitespace-nowrap"
                          >
                            View Results
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => router.push(`/teacher/examinations/${exam.id}`)}
                          aria-label={`View ${exam.title}`}
                          className="p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push(`/teacher/question-editor?examId=${exam.id}`)}
                          aria-label={`Edit questions for ${exam.title}`}
                          className="p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(exam.id, exam.title)}
                          aria-label={`Duplicate ${exam.title}`}
                          className="p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteModal(exam)}
                          aria-label={`Delete ${exam.title}`}
                          title="Delete examination"
                          className="p-1.5 rounded text-on-surface-variant hover:bg-error-container hover:text-error"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Type "delete" Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-exam-modal-title"
        >
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md shadow-xl p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-error">
                <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2
                  id="delete-exam-modal-title"
                  className="font-headline text-lg font-bold text-on-surface"
                >
                  Delete Examination
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleting}
                aria-label="Close delete dialog"
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-low"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2 text-sm text-on-surface-variant">
              <p>
                You are about to permanently delete{' '}
                <strong className="text-on-surface">{deleteTarget.title}</strong> ({deleteTarget.subjectCode}).
              </p>
              {deleteTarget.status === 'Live' && (
                <p className="p-3 rounded border border-error/30 bg-error-container text-on-error-container text-xs font-medium">
                  This examination is currently Live. Deleting it will immediately end its classroom session and remove it from Live Monitoring.
                </p>
              )}
              <p className="text-xs">
                To confirm, type <strong className="font-mono text-on-surface">delete</strong> below and submit.
              </p>
            </div>

            <form onSubmit={handleConfirmDelete} className="flex flex-col gap-4">
              <div>
                <label
                  htmlFor="confirm-delete-input"
                  className="sr-only"
                >
                  Type delete to confirm
                </label>
                <input
                  id="confirm-delete-input"
                  type="text"
                  autoFocus
                  autoComplete="off"
                  value={deleteConfirmText}
                  onChange={(e) => {
                    setDeleteConfirmText(e.target.value);
                    if (deleteError) setDeleteError(null);
                  }}
                  placeholder="Type delete to confirm"
                  className="w-full px-3.5 py-2.5 rounded border border-outline-variant bg-surface text-sm text-on-surface placeholder:text-outline focus:border-error focus:ring-2 focus:ring-error/20 focus:outline-none"
                />
                {deleteError && (
                  <p role="alert" className="text-xs text-error font-medium mt-1.5">
                    {deleteError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={deleting}
                  className="px-4 py-2 rounded border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting || deleteConfirmText.trim().toLowerCase() !== 'delete'}
                  className="px-4 py-2 rounded bg-error text-on-error font-label text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {deleting ? 'Deleting...' : 'Delete Examination'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
