'use client';

import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';

export default function StudentManagementPage() {
  const { students } = usePariksharthi();

  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('All Classes');

  const classes = useMemo(
    () => ['All Classes', ...Array.from(new Set(students.map((s) => s.className)))],
    [students]
  );

  const filteredStudents = useMemo(() => {
    return students.filter((stu) => {
      if (classFilter !== 'All Classes' && stu.className !== classFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!stu.name.toLowerCase().includes(q) && !stu.rollNo.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [students, classFilter, searchQuery]);

  const handleExportList = () => {
    const header = ['Name', 'Roll Number', 'Class', 'Exams Taken', 'Avg Score'];
    const rows = filteredStudents.map((s) => [
      `"${s.name}"`,
      s.rollNo,
      `"${s.className}"`,
      String(s.examsTaken),
      `${s.avgScore}%`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pariksharthi_students.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">Students</h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            486 enrolled students across 6 classes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportList}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Export List</span>
        </button>
      </header>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-7 relative flex items-center">
          <Search
            className="w-4 h-4 text-on-surface-variant absolute left-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student name or roll number..."
            className="w-full pl-10 pr-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <div className="md:col-span-5">
          <select
            aria-label="Class Filter"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-full px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
          >
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                {cls === 'All Classes' ? 'All Classes (486)' : cls}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-5 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                  Student Name
                </th>
                <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                  Roll Number
                </th>
                <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant">
                  Class
                </th>
                <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                  Exams Taken
                </th>
                <th className="px-4 py-3.5 font-label text-xs font-medium text-on-surface-variant text-right">
                  Avg Score
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {filteredStudents.map((stu) => (
                <tr key={stu.id} className="hover:bg-surface-container-low/50 transition-colors">
                  <td className="px-5 py-4 font-body text-sm font-medium text-on-surface">
                    {stu.name}
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-on-surface-variant tabular-nums">
                    {stu.rollNo}
                  </td>
                  <td className="px-4 py-4 font-body text-xs text-on-surface-variant">
                    {stu.className}
                  </td>
                  <td className="px-4 py-4 font-body text-sm text-on-surface text-right tabular-nums">
                    {stu.examsTaken}
                  </td>
                  <td
                    className={`px-4 py-4 font-body text-sm text-right tabular-nums font-medium ${
                      stu.avgScore >= 80 ? 'text-success' : 'text-on-surface'
                    }`}
                  >
                    {stu.avgScore.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
