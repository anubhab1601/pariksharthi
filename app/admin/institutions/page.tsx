'use client';

import React, { useState } from 'react';
import { Building2, X } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';

export default function AdminInstitutionsPage() {
  const { institutions, addInstitution, toggleInstitutionStatus } = usePariksharthi();

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [departments, setDepartments] = useState('4');
  const [courses, setCourses] = useState('12');
  const [teachers, setTeachers] = useState('25');
  const [students, setStudents] = useState('420');
  const [classes, setClasses] = useState('10');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      setErrorMsg('Please provide both the institution name and code.');
      return;
    }
    addInstitution({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      departments: Math.max(1, Number(departments) || 1),
      courses: Math.max(1, Number(courses) || 1),
      teachers: Math.max(1, Number(teachers) || 1),
      students: Math.max(1, Number(students) || 1),
      classes: Math.max(1, Number(classes) || 1),
      status: 'Active',
    });
    setName('');
    setCode('');
    setErrorMsg(null);
    setModalOpen(false);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight">
            Institution Management
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Manage affiliated institutions, departments, courses, and class rosters.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 self-start sm:self-auto"
        >
          <Building2 className="w-4 h-4" aria-hidden="true" />
          <span>Add Institution</span>
        </button>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {institutions.map((inst) => (
          <article
            key={inst.id}
            className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-title text-lg font-semibold text-on-surface">{inst.name}</h2>
                <p className="font-body text-xs text-on-surface-variant mt-0.5">
                  Code: {inst.code} · {inst.departments} Departments · {inst.courses} Courses
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleInstitutionStatus(inst.id)}
                title="Toggle institution active status"
                className={`px-2.5 py-0.5 rounded-full font-label text-xs font-medium shrink-0 transition-opacity hover:opacity-85 ${
                  inst.status === 'Active'
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-warning-container text-on-warning-container'
                }`}
              >
                {inst.status}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-3 border-t border-outline-variant">
              <div>
                <p className="font-label text-xs font-medium text-on-surface-variant">Teachers</p>
                <p className="font-title text-base font-semibold tabular-nums text-on-surface mt-0.5">
                  {inst.teachers.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="font-label text-xs font-medium text-on-surface-variant">Students</p>
                <p className="font-title text-base font-semibold tabular-nums text-on-surface mt-0.5">
                  {inst.students.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="font-label text-xs font-medium text-on-surface-variant">Classes</p>
                <p className="font-title text-base font-semibold tabular-nums text-on-surface mt-0.5">
                  {inst.classes.toLocaleString()}
                </p>
              </div>
            </div>
          </article>
        ))}
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-institution-title"
          className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg max-w-md w-full p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <h2
                id="add-institution-title"
                className="font-headline text-lg font-semibold text-on-surface"
              >
                Add Affiliated Institution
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

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-xs font-medium"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleAdd} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-medium text-on-surface">
                  Institution Name
                </span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Institute of Information Technology"
                  className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Code</span>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="IIT-03"
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Depts</span>
                  <input
                    type="number"
                    min={1}
                    value={departments}
                    onChange={(e) => setDepartments(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Courses</span>
                  <input
                    type="number"
                    min={1}
                    value={courses}
                    onChange={(e) => setCourses(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Teachers</span>
                  <input
                    type="number"
                    min={1}
                    value={teachers}
                    onChange={(e) => setTeachers(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Students</span>
                  <input
                    type="number"
                    min={1}
                    value={students}
                    onChange={(e) => setStudents(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-xs font-medium text-on-surface">Classes</span>
                  <input
                    type="number"
                    min={1}
                    value={classes}
                    onChange={(e) => setClasses(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-sm text-on-surface tabular-nums"
                  />
                </label>
              </div>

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
                  className="px-5 py-2 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
                >
                  Create Institution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
