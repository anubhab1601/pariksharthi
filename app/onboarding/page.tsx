'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { useFirebase } from '@/components/firebase-provider';
import { saveUserProfileToFirestore } from '@/lib/firebase';

function OnboardingInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preferredRole = searchParams.get('role');
  const { user } = useFirebase();

  const {
    teacherProfile,
    studentProfile,
    updateTeacherProfile,
    updateStudentProfile,
  } = usePariksharthi();

  // Teacher onboarding state
  const [tName, setTName] = useState(teacherProfile.fullName);
  const [tInstitution, setTInstitution] = useState(teacherProfile.institution);
  const [tDepartment, setTDepartment] = useState(teacherProfile.department);
  const [tDesignation, setTDesignation] = useState(teacherProfile.designation);
  const [tSubjects, setTSubjects] = useState('Data Structures, DBMS, Machine Learning');

  // Student onboarding state
  const [sName, setSName] = useState(studentProfile.fullName);
  const [sInstitution, setSInstitution] = useState(studentProfile.institution);
  const [sCourse, setSCourse] = useState('B.Tech');
  const [sDepartment, setSDepartment] = useState('Computer Science');
  const [sSemester, setSSemester] = useState(studentProfile.semester);
  const [sRollNo, setSRollNo] = useState(studentProfile.rollNo);

  const handleTeacherComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName = tName.trim() || teacherProfile.fullName;
    const resolvedInst = tInstitution.trim() || teacherProfile.institution;
    const resolvedDept = tDepartment.trim() || teacherProfile.department;
    const resolvedDesig = tDesignation.trim() || teacherProfile.designation;

    updateTeacherProfile({
      fullName: resolvedName,
      institution: resolvedInst,
      department: resolvedDept,
      designation: resolvedDesig,
    });

    if (user?.uid) {
      try {
        await saveUserProfileToFirestore(user.uid, {
          displayName: resolvedName,
          role: 'teacher',
          institution: resolvedInst,
          departmentOrCourse: resolvedDept,
          semesterOrDesignation: resolvedDesig,
          rollOrEmployeeId: user.uid.slice(0, 12),
          email: user.email || 'faculty@nie.ac.in',
        });
      } catch {
        // Keep onboarding flow smooth if Firestore rules have not been deployed yet
      }
    }

    router.push('/teacher');
  };

  const handleStudentComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName = sName.trim() || studentProfile.fullName;
    const resolvedInst = sInstitution.trim() || studentProfile.institution;
    const resolvedCourseDept = `${sCourse.trim()} ${sDepartment.trim()}`.trim();
    const resolvedSem = sSemester.trim() || studentProfile.semester;
    const resolvedRoll = sRollNo.trim() || studentProfile.rollNo;

    updateStudentProfile({
      fullName: resolvedName,
      institution: resolvedInst,
      courseDepartment: resolvedCourseDept,
      semester: resolvedSem,
      rollNo: resolvedRoll,
    });

    if (user?.uid) {
      try {
        await saveUserProfileToFirestore(user.uid, {
          displayName: resolvedName,
          role: 'student',
          institution: resolvedInst,
          departmentOrCourse: resolvedCourseDept,
          semesterOrDesignation: resolvedSem,
          rollOrEmployeeId: resolvedRoll,
          email: user.email || studentProfile.email,
        });
      } catch {
        // Keep onboarding flow smooth if Firestore rules have not been deployed yet
      }
    }

    router.push('/student');
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded bg-primary text-on-primary inline-flex items-center justify-center">
            <GraduationCap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-base font-bold text-on-surface">PARIKSHARTHI</span>
        </Link>
        <span className="font-label text-xs font-medium text-on-surface-variant">
          Complete Your Profile
        </span>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Teacher Onboarding Card */}
        <form
          onSubmit={handleTeacherComplete}
          className={`bg-surface-container-lowest rounded-md p-6 flex flex-col gap-4 ${
            preferredRole === 'teacher'
              ? 'border-2 border-primary'
              : 'border border-outline-variant'
          }`}
        >
          <div>
            <span className="inline-block font-label text-xs font-medium text-primary">
              Teacher Onboarding
            </span>
            <h1 className="font-headline text-xl font-semibold text-on-surface mt-1">
              Faculty Profile Setup
            </h1>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-medium text-on-surface">Full Name</span>
            <input
              type="text"
              value={tName}
              onChange={(e) => setTName(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-medium text-on-surface">Institution</span>
            <input
              type="text"
              value={tInstitution}
              onChange={(e) => setTInstitution(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Department</span>
              <input
                type="text"
                value={tDepartment}
                onChange={(e) => setTDepartment(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Designation</span>
              <input
                type="text"
                value={tDesignation}
                onChange={(e) => setTDesignation(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-medium text-on-surface">
              Subjects Taught
            </span>
            <input
              type="text"
              value={tSubjects}
              onChange={(e) => setTSubjects(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
            />
          </label>

          <button
            type="submit"
            className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
          >
            Complete Teacher Setup
          </button>
        </form>

        {/* Student Onboarding Card */}
        <form
          onSubmit={handleStudentComplete}
          className={`bg-surface-container-lowest rounded-md p-6 flex flex-col gap-4 ${
            preferredRole === 'student'
              ? 'border-2 border-primary'
              : 'border border-outline-variant'
          }`}
        >
          <div>
            <span className="inline-block font-label text-xs font-medium text-secondary">
              Student Onboarding
            </span>
            <h2 className="font-headline text-xl font-semibold text-on-surface mt-1">
              Student Profile Setup
            </h2>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-medium text-on-surface">Full Name</span>
            <input
              type="text"
              value={sName}
              onChange={(e) => setSName(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-medium text-on-surface">Institution</span>
            <input
              type="text"
              value={sInstitution}
              onChange={(e) => setSInstitution(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Course</span>
              <input
                type="text"
                value={sCourse}
                onChange={(e) => setSCourse(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Department</span>
              <input
                type="text"
                value={sDepartment}
                onChange={(e) => setSDepartment(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Semester</span>
              <input
                type="text"
                value={sSemester}
                onChange={(e) => setSSemester(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-medium text-on-surface">Roll Number</span>
              <input
                type="text"
                value={sRollNo}
                onChange={(e) => setSRollNo(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-sm text-on-surface font-mono"
              />
            </label>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95"
          >
            Complete Student Setup
          </button>
        </form>
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6 text-sm text-on-surface-variant">
          Loading profile setup...
        </div>
      }
    >
      <OnboardingInner />
    </Suspense>
  );
}
