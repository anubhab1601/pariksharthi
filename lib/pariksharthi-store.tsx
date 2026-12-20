'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  ActivityFeedItem,
  AdminActivityItem,
  AdminManagedUser,
  Examination,
  ExamSubmissionReceipt,
  InstitutionRecord,
  LiveSessionStudent,
  PlatformSettings,
  Question,
  StudentExamResult,
  StudentHistoryRecord,
  StudentProfile,
  StudentPublishedResultItem,
  StudentRecord,
  TeacherProfile,
} from './types';
import { useFirebase } from '@/components/firebase-provider';
import { safeFetchJson } from '@/lib/safe-fetch';
import type { PublicAuthUser } from '@/lib/auth-backend';
import {
  extractRegNoFromStudentEmail,
  isGenericRollPlaceholder,
  isNamePlaceholderOrRegNo,
} from '@/lib/candidate-label';

const UNIVERSITY_NAME = 'C. V. Raman Global University';

interface PariksharthiState {
  teacherProfile: TeacherProfile;
  studentProfile: StudentProfile;
  examinations: Examination[];
  questions: Question[];
  students: StudentRecord[];
  liveStudents: LiveSessionStudent[];
  results: StudentExamResult[];
  studentHistory: StudentHistoryRecord[];
  studentPublishedResults: StudentPublishedResultItem[];
  lastSubmissionReceipt: ExamSubmissionReceipt;
  activityFeed: ActivityFeedItem[];
  adminUsers: AdminManagedUser[];
  institutions: InstitutionRecord[];
  platformSettings: PlatformSettings;
  adminActivity: AdminActivityItem[];
}

interface PariksharthiContextValue extends PariksharthiState {
  hydrated: boolean;
  updateTeacherProfile: (patch: Partial<TeacherProfile>) => void;
  updateStudentProfile: (patch: Partial<StudentProfile>) => void;
  recordExamSubmission: (receipt: ExamSubmissionReceipt) => void;
  addExamination: (exam: Examination) => void;
  updateExamination: (id: string, patch: Partial<Examination>) => void;
  duplicateExamination: (id: string) => Examination | null;
  deleteExamination: (id: string) => void;
  addQuestion: (question: Question, attachToExamId?: string) => void;
  addQuestionsBulk: (newQuestions: Question[]) => void;
  updateQuestion: (id: string, patch: Partial<Question>) => void;
  deleteQuestion: (id: string) => void;
  reorderExamQuestions: (examId: string, orderedQuestionIds: string[]) => void;
  acknowledgeLiveFlag: (studentId: string) => void;
  sendCalmReminder: (studentId: string) => void;
  updateStudentResult: (
    resultId: string,
    teacherFeedback: string,
    updatedMarks?: Record<string, number>
  ) => void;
  togglePublishResults: (examId: string) => void;
  setAutoReleaseResults: (examId: string, enabled: boolean) => void;
  addActivity: (item: Omit<ActivityFeedItem, 'id'>) => void;
  inviteAdminUser: (user: Omit<AdminManagedUser, 'id'>) => void;
  toggleAdminUserStatus: (userId: string) => void;
  addInstitution: (inst: Omit<InstitutionRecord, 'id'>) => void;
  toggleInstitutionStatus: (instId: string) => void;
  updatePlatformSettings: (patch: Partial<PlatformSettings>) => void;
}

function deriveInitials(name: string, fallback: string): string {
  const parts = name.replace(/^(Prof\.|Dr\.)\s*/i, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function createCleanStateForUser(authUser: PublicAuthUser | null): PariksharthiState {
  const isTeacher = authUser?.role === 'teacher';
  const isStudent = authUser?.role === 'student';

  const resolvedRegNo = isStudent
    ? (authUser?.registrationNumber && !isGenericRollPlaceholder(authUser.registrationNumber)
        ? authUser.registrationNumber
        : extractRegNoFromStudentEmail(authUser?.email)) || ''
    : '';
  const teacherName = isTeacher && authUser?.name ? authUser.name : 'Faculty Member';
  const rawStudentName = isStudent && authUser?.name ? authUser.name : 'Student';
  const studentName = isNamePlaceholderOrRegNo(
    rawStudentName,
    resolvedRegNo,
    authUser?.email
  )
    ? 'Student'
    : rawStudentName;

  return {
    teacherProfile: {
      fullName: teacherName,
      shortName: teacherName,
      initials: deriveInitials(teacherName, 'FM'),
      designation: 'Faculty',
      institution: UNIVERSITY_NAME,
      department: (isTeacher && authUser?.department) || 'Computer Science & Engineering',
      defaultRandomizeQuestions: true,
      defaultAutoSubmit: true,
      emailSummaryOnComplete: true,
    },
    studentProfile: {
      fullName: studentName,
      initials: deriveInitials(studentName, 'ST'),
      rollNo: resolvedRegNo,
      courseDepartment: (isStudent && authUser?.department) || 'B.Tech',
      semester: 'Semester V',
      institution: UNIVERSITY_NAME,
      email: (isStudent && authUser?.email) || '',
      notifyExamPublished: true,
      notifyReminders: false,
    },
    examinations: [],
    questions: [],
    students: [],
    liveStudents: [],
    results: [],
    studentHistory: [],
    studentPublishedResults: [],
    lastSubmissionReceipt: {
      receiptId: '',
      examTitle: '',
      subjectCode: '',
      submittedAt: '',
      candidateName: studentName,
      candidateRollNo: resolvedRegNo,
      answeredCount: 0,
      unansweredCount: 0,
      markedCount: 0,
      totalQuestions: 0,
      score: 0,
      totalMarks: 0,
    },
    activityFeed: [],
    adminUsers: [],
    institutions: [],
    platformSettings: {
      requireInstitutionalDomain: true,
      enforceSessionTimeout: true,
      enableAiAssistantForFaculty: true,
    },
    adminActivity: [],
  };
}

const serverFallbackState: PariksharthiState = createCleanStateForUser(null);

const snapshotCacheByKey = new Map<
  string,
  { raw: string | null; snapshot: PariksharthiState; userKey: string }
>();
const listeners = new Set<() => void>();

let uniqueIdCounter = 0;

function createUniqueId(prefix: string): string {
  uniqueIdCounter += 1;
  return `${prefix}-${Date.now()}-${uniqueIdCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

function ensureUniqueIds<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.map((item, idx) => {
    const baseId = item.id || `item-${idx}`;
    if (!seen.has(baseId)) {
      seen.add(baseId);
      return item;
    }
    let nextId = `${baseId}-${idx}`;
    let bump = 1;
    while (seen.has(nextId)) {
      nextId = `${baseId}-${idx}-${bump}`;
      bump += 1;
    }
    seen.add(nextId);
    return { ...item, id: nextId };
  });
}

function emitChange() {
  listeners.forEach((listener) => listener());
}

function readSnapshotForScope(
  storageKey: string,
  authUser: PublicAuthUser | null
): PariksharthiState {
  if (typeof window === 'undefined') return serverFallbackState;
  const userKey = authUser
    ? `${authUser.role}:${authUser.email}:${authUser.name}:${authUser.registrationNumber ?? ''}:${authUser.department ?? ''}`
    : 'guest';
  try {
    const raw = window.localStorage.getItem(storageKey);
    const cached = snapshotCacheByKey.get(storageKey);
    if (cached && cached.raw === raw && cached.userKey === userKey) {
      return cached.snapshot;
    }

    const cleanDefaults = createCleanStateForUser(authUser);
    if (!raw) {
      snapshotCacheByKey.set(storageKey, { raw: null, snapshot: cleanDefaults, userKey });
      return cleanDefaults;
    }

    const parsed = JSON.parse(raw) as Partial<PariksharthiState>;
    const normalized: PariksharthiState = {
      teacherProfile: parsed.teacherProfile
        ? {
            ...cleanDefaults.teacherProfile,
            ...parsed.teacherProfile,
            institution: UNIVERSITY_NAME,
          }
        : cleanDefaults.teacherProfile,
      studentProfile: parsed.studentProfile
        ? (() => {
            const effectiveRoll =
              (authUser?.role === 'student'
                ? cleanDefaults.studentProfile.rollNo || parsed.studentProfile.rollNo
                : parsed.studentProfile.rollNo) || '';
            const serverHasRealName =
              authUser?.role === 'student' &&
              !isNamePlaceholderOrRegNo(authUser.name, effectiveRoll, authUser.email);
            const localHasRealName = !isNamePlaceholderOrRegNo(
              parsed.studentProfile.fullName,
              effectiveRoll,
              authUser?.email ?? parsed.studentProfile.email
            );
            const resolvedFullName = serverHasRealName
              ? authUser!.name
              : localHasRealName
                ? parsed.studentProfile.fullName
                : 'Student';
            return {
              ...cleanDefaults.studentProfile,
              ...parsed.studentProfile,
              fullName: resolvedFullName,
              initials: deriveInitials(resolvedFullName, 'ST'),
              institution: UNIVERSITY_NAME,
              rollNo: effectiveRoll,
              ...(authUser?.role === 'student' ? { email: authUser.email } : {}),
            };
          })()
        : cleanDefaults.studentProfile,
      examinations: Array.isArray(parsed.examinations)
        ? ensureUniqueIds(parsed.examinations)
        : [],
      questions: Array.isArray(parsed.questions) ? ensureUniqueIds(parsed.questions) : [],
      students: Array.isArray(parsed.students) ? parsed.students : [],
      liveStudents: Array.isArray(parsed.liveStudents) ? parsed.liveStudents : [],
      results: Array.isArray(parsed.results) ? parsed.results : [],
      studentHistory: Array.isArray(parsed.studentHistory) ? parsed.studentHistory : [],
      studentPublishedResults: Array.isArray(parsed.studentPublishedResults)
        ? parsed.studentPublishedResults
        : [],
      lastSubmissionReceipt: parsed.lastSubmissionReceipt ?? cleanDefaults.lastSubmissionReceipt,
      activityFeed: Array.isArray(parsed.activityFeed)
        ? ensureUniqueIds(parsed.activityFeed)
        : [],
      adminUsers: Array.isArray(parsed.adminUsers) ? ensureUniqueIds(parsed.adminUsers) : [],
      institutions: Array.isArray(parsed.institutions)
        ? ensureUniqueIds(parsed.institutions)
        : [],
      platformSettings: parsed.platformSettings ?? cleanDefaults.platformSettings,
      adminActivity: Array.isArray(parsed.adminActivity)
        ? ensureUniqueIds(parsed.adminActivity)
        : [],
    };

    snapshotCacheByKey.set(storageKey, { raw, snapshot: normalized, userKey });
    return normalized;
  } catch {
    return createCleanStateForUser(authUser);
  }
}

function getServerSnapshot(): PariksharthiState {
  return serverFallbackState;
}

const emptySubscribe = () => () => {};

const PariksharthiContext = createContext<PariksharthiContextValue | null>(null);

export function PariksharthiProvider({ children }: { children: React.ReactNode }) {
  const { authUser, authToken, setAuthSession } = useFirebase();
  const autoSyncedUserIdRef = useRef<string | null>(null);

  const storageKey = useMemo(
    () =>
      authUser
        ? `pariksharthi_workspace_v2:${authUser.role}:${authUser.email.toLowerCase()}`
        : 'pariksharthi_workspace_v2:guest',
    [authUser]
  );

  const subscribe = useCallback(
    (listener: () => void) => {
      listeners.add(listener);
      const onStorage = (e: StorageEvent) => {
        if (e.key === storageKey) {
          snapshotCacheByKey.delete(storageKey);
          listener();
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('storage', onStorage);
      }
      return () => {
        listeners.delete(listener);
        if (typeof window !== 'undefined') {
          window.removeEventListener('storage', onStorage);
        }
      };
    },
    [storageKey]
  );

  const getSnapshot = useCallback(
    () => readSnapshotForScope(storageKey, authUser),
    [storageKey, authUser]
  );

  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  useEffect(() => {
    if (!hydrated || !authUser || authUser.role !== 'student') return;
    if (autoSyncedUserIdRef.current === authUser.id) return;

    const effectiveRoll =
      state.studentProfile.rollNo ||
      authUser.registrationNumber ||
      extractRegNoFromStudentEmail(authUser.email) ||
      '';
    const serverNeedsName = isNamePlaceholderOrRegNo(
      authUser.name,
      effectiveRoll,
      authUser.email
    );
    const localHasRealName = !isNamePlaceholderOrRegNo(
      state.studentProfile.fullName,
      effectiveRoll,
      authUser.email
    );

    if (!serverNeedsName || !localHasRealName) return;

    autoSyncedUserIdRef.current = authUser.id;
    let active = true;
    void safeFetchJson<{ user?: PublicAuthUser; token?: string }>('/api/auth/me', {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        name: state.studentProfile.fullName.trim(),
        registrationNumber: effectiveRoll || undefined,
      }),
    }).then((res) => {
      if (active && res.ok && res.data?.user && res.data?.token) {
        setAuthSession(res.data.user, res.data.token);
      }
    });

    return () => {
      active = false;
    };
  }, [
    hydrated,
    authUser,
    authToken,
    state.studentProfile.fullName,
    state.studentProfile.rollNo,
    setAuthSession,
  ]);

  const updateStore = useCallback(
    (updater: (prev: PariksharthiState) => PariksharthiState) => {
      const prev = readSnapshotForScope(storageKey, authUser);
      const next = updater(prev);
      if (next === prev) return;
      const userKey = authUser
        ? `${authUser.role}:${authUser.email}:${authUser.name}:${authUser.registrationNumber ?? ''}:${authUser.department ?? ''}`
        : 'guest';
      if (typeof window !== 'undefined') {
        try {
          const serialized = JSON.stringify(next);
          snapshotCacheByKey.set(storageKey, { raw: serialized, snapshot: next, userKey });
          window.localStorage.setItem(storageKey, serialized);
        } catch {
          // Ignore quota errors
        }
      }
      emitChange();
    },
    [storageKey, authUser]
  );

  const addActivity = (item: Omit<ActivityFeedItem, 'id'>) => {
    updateStore((prev) => ({
      ...prev,
      activityFeed: [{ ...item, id: createUniqueId('act') }, ...prev.activityFeed].slice(0, 10),
    }));
  };

  const updateTeacherProfile = (patch: Partial<TeacherProfile>) => {
    updateStore((prev) => {
      const nextFull = patch.fullName ?? prev.teacherProfile.fullName;
      const parts = nextFull.replace(/^Prof\.\s*/i, '').trim().split(/\s+/);
      const shortName =
        patch.shortName ??
        (parts.length >= 2
          ? `Prof. ${parts[0][0]}. ${parts[parts.length - 1]}`
          : nextFull);
      const initials =
        patch.initials ??
        (parts.length >= 2
          ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
          : nextFull.slice(0, 2).toUpperCase());

      return {
        ...prev,
        teacherProfile: {
          ...prev.teacherProfile,
          ...patch,
          shortName,
          initials,
        },
      };
    });
  };

  const addExamination = (exam: Examination) => {
    updateStore((prev) => ({
      ...prev,
      examinations: [exam, ...prev.examinations],
      activityFeed: [
        {
          id: createUniqueId('act'),
          kind: 'primary' as const,
          message: `${exam.status === 'Draft' ? 'Saved draft for' : 'Published examination'}`,
          highlight: exam.title,
          meta: 'Just now',
        },
        ...prev.activityFeed,
      ].slice(0, 10),
    }));
  };

  const updateExamination = useCallback(
    (id: string, patch: Partial<Examination>) => {
      updateStore((prev) => {
        const idx = prev.examinations.findIndex((e) => e.id === id);
        if (idx === -1) return prev;
        const curr = prev.examinations[idx];
        const nextExam = { ...curr, ...patch };
        let changed = false;
        for (const k of Object.keys(patch) as Array<keyof Examination>) {
          if (curr[k] !== nextExam[k]) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
        const examinations = prev.examinations.slice();
        examinations[idx] = nextExam;
        return { ...prev, examinations };
      });
    },
    [updateStore]
  );

  const duplicateExamination = (id: string) => {
    const source = state.examinations.find((e) => e.id === id);
    if (!source) return null;
    const copy: Examination = {
      ...source,
      id: createUniqueId('exam'),
      slug: `${source.slug}-copy`,
      title: `${source.title} (Copy)`,
      status: 'Draft',
      resultsPublished: false,
    };
    updateStore((prev) => ({
      ...prev,
      examinations: [copy, ...prev.examinations],
    }));
    return copy;
  };

  const deleteExamination = useCallback(
    (id: string) => {
      updateStore((prev) => {
        if (!prev.examinations.some((e) => e.id === id)) return prev;
        return {
          ...prev,
          examinations: prev.examinations.filter((e) => e.id !== id),
        };
      });
    },
    [updateStore]
  );

  const addQuestion = (question: Question, attachToExamId?: string) => {
    updateStore((prev) => ({
      ...prev,
      questions: [question, ...prev.questions],
      examinations: attachToExamId
        ? prev.examinations.map((exam) =>
            exam.id === attachToExamId
              ? { ...exam, questionIds: [...exam.questionIds, question.id] }
              : exam
          )
        : prev.examinations,
    }));
  };

  const addQuestionsBulk = (newQuestions: Question[]) => {
    if (!newQuestions.length) return;
    updateStore((prev) => ({
      ...prev,
      questions: [...newQuestions, ...prev.questions],
      activityFeed: [
        {
          id: createUniqueId('act'),
          kind: 'success' as const,
          message: `Added ${newQuestions.length} questions to`,
          highlight: 'Question Bank',
          meta: 'Just now',
        },
        ...prev.activityFeed,
      ].slice(0, 10),
    }));
  };

  const updateQuestion = (id: string, patch: Partial<Question>) => {
    updateStore((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  };

  const deleteQuestion = (id: string) => {
    updateStore((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== id),
      examinations: prev.examinations.map((exam) => ({
        ...exam,
        questionIds: exam.questionIds.filter((qId) => qId !== id),
      })),
    }));
  };

  const reorderExamQuestions = (examId: string, orderedQuestionIds: string[]) => {
    updateStore((prev) => ({
      ...prev,
      examinations: prev.examinations.map((exam) =>
        exam.id === examId ? { ...exam, questionIds: orderedQuestionIds } : exam
      ),
    }));
  };

  const acknowledgeLiveFlag = (studentId: string) => {
    updateStore((prev) => ({
      ...prev,
      liveStudents: prev.liveStudents.map((stu) =>
        stu.studentId === studentId
          ? {
              ...stu,
              status: stu.status === 'Requires Attention' ? 'In Progress' : stu.status,
              violationsCount: 0,
              events: stu.events.map((ev) => ({ ...ev, acknowledged: true })),
            }
          : stu
      ),
    }));
  };

  const sendCalmReminder = (studentId: string) => {
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    updateStore((prev) => ({
      ...prev,
      liveStudents: prev.liveStudents.map((stu) =>
        stu.studentId === studentId
          ? {
              ...stu,
              lastReminderSent: nowLabel,
            }
          : stu
      ),
    }));
  };

  const updateStudentResult = (
    resultId: string,
    teacherFeedback: string,
    updatedMarks?: Record<string, number>
  ) => {
    updateStore((prev) => ({
      ...prev,
      results: prev.results.map((res) => {
        if (res.id !== resultId) return res;
        const nextReviews = res.questionReviews.map((qr) =>
          updatedMarks && updatedMarks[qr.questionId] !== undefined
            ? { ...qr, marksAwarded: updatedMarks[qr.questionId] }
            : qr
        );
        const delta = nextReviews.reduce((acc, q) => {
          const orig = res.questionReviews.find((o) => o.questionId === q.questionId);
          return acc + (q.marksAwarded - (orig?.marksAwarded ?? 0));
        }, 0);
        const nextObtained = Math.max(0, Math.min(res.totalMarks, res.obtainedMarks + delta));
        const nextPct = Number(((nextObtained / res.totalMarks) * 100).toFixed(1));
        return {
          ...res,
          obtainedMarks: nextObtained,
          percentage: nextPct,
          passed: nextPct >= 40,
          teacherFeedback,
          questionReviews: nextReviews,
        };
      }),
    }));
  };

  const togglePublishResults = (examId: string) => {
    updateStore((prev) => {
      const target = prev.examinations.find((e) => e.id === examId);
      const nextPublished = !(target?.resultsPublished ?? false);
      return {
        ...prev,
        examinations: prev.examinations.map((e) =>
          e.id === examId ? { ...e, resultsPublished: nextPublished } : e
        ),
        activityFeed: target
          ? [
              {
                id: createUniqueId('act'),
                kind: 'primary' as const,
                message: nextPublished ? 'Results published for' : 'Results unpublished for',
                highlight: target.title,
                meta: `Just now · ${target.enrolledCount} students`,
              },
              ...prev.activityFeed,
            ].slice(0, 10)
          : prev.activityFeed,
      };
    });
  };

  const setAutoReleaseResults = (examId: string, enabled: boolean) => {
    updateStore((prev) => ({
      ...prev,
      examinations: prev.examinations.map((e) =>
        e.id === examId ? { ...e, autoReleaseResultsOnEnd: enabled } : e
      ),
    }));
  };

  const updateStudentProfile = (patch: Partial<StudentProfile>) => {
    updateStore((prev) => {
      const nextFull = patch.fullName ?? prev.studentProfile.fullName;
      const parts = nextFull.trim().split(/\s+/);
      const initials =
        patch.initials ??
        (parts.length >= 2
          ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
          : nextFull.slice(0, 2).toUpperCase());
      return {
        ...prev,
        studentProfile: {
          ...prev.studentProfile,
          ...patch,
          initials,
        },
      };
    });
  };

  const recordExamSubmission = (receipt: ExamSubmissionReceipt) => {
    updateStore((prev) => ({
      ...prev,
      lastSubmissionReceipt: receipt,
      liveStudents: prev.liveStudents.map((stu) =>
        stu.rollNo === receipt.candidateRollNo
          ? {
              ...stu,
              status: 'Submitted',
              lastActivity: 'Just now',
              answeredCount: receipt.answeredCount,
            }
          : stu
      ),
      activityFeed: [
        {
          id: createUniqueId('act'),
          kind: 'success' as const,
          message: `${receipt.candidateName} submitted`,
          highlight: receipt.examTitle,
          meta: `Just now · Receipt ${receipt.receiptId}`,
        },
        ...prev.activityFeed,
      ].slice(0, 10),
    }));
  };

  const inviteAdminUser = (user: Omit<AdminManagedUser, 'id'>) => {
    const nextUser: AdminManagedUser = {
      ...user,
      id: createUniqueId('usr'),
    };
    updateStore((prev) => ({
      ...prev,
      adminUsers: [nextUser, ...prev.adminUsers],
      adminActivity: [
        {
          id: createUniqueId('adm-act'),
          title: `Invited ${user.role.toLowerCase()}:`,
          highlight: user.name,
          meta: `Just now · ${user.department}`,
        },
        ...prev.adminActivity,
      ].slice(0, 8),
    }));
  };

  const toggleAdminUserStatus = (userId: string) => {
    updateStore((prev) => {
      const target = prev.adminUsers.find((u) => u.id === userId);
      const nextStatus = target?.status === 'Active' ? 'Inactive' : 'Active';
      return {
        ...prev,
        adminUsers: prev.adminUsers.map((u) =>
          u.id === userId ? { ...u, status: nextStatus } : u
        ),
        adminActivity: target
          ? [
              {
                id: createUniqueId('adm-act'),
                title: `${nextStatus === 'Active' ? 'Reactivated' : 'Deactivated'} account:`,
                highlight: target.name,
                meta: `Just now · ${target.role}`,
              },
              ...prev.adminActivity,
            ].slice(0, 8)
          : prev.adminActivity,
      };
    });
  };

  const addInstitution = (inst: Omit<InstitutionRecord, 'id'>) => {
    const nextInst: InstitutionRecord = {
      ...inst,
      id: createUniqueId('inst'),
    };
    updateStore((prev) => ({
      ...prev,
      institutions: [nextInst, ...prev.institutions],
      adminActivity: [
        {
          id: createUniqueId('adm-act'),
          title: 'Added affiliated institution:',
          highlight: inst.name,
          meta: `Just now · Code ${inst.code}`,
        },
        ...prev.adminActivity,
      ].slice(0, 8),
    }));
  };

  const toggleInstitutionStatus = (instId: string) => {
    updateStore((prev) => ({
      ...prev,
      institutions: prev.institutions.map((inst) =>
        inst.id === instId
          ? { ...inst, status: inst.status === 'Active' ? 'Suspended' : 'Active' }
          : inst
      ),
    }));
  };

  const updatePlatformSettings = (patch: Partial<PlatformSettings>) => {
    updateStore((prev) => ({
      ...prev,
      platformSettings: {
        ...prev.platformSettings,
        ...patch,
      },
      adminActivity: [
        {
          id: createUniqueId('adm-act'),
          title: 'Platform security & registration settings updated',
          meta: 'Just now · System Administrator',
        },
        ...prev.adminActivity,
      ].slice(0, 8),
    }));
  };

  return (
    <PariksharthiContext.Provider
      value={{
        ...state,
        hydrated,
        updateTeacherProfile,
        updateStudentProfile,
        recordExamSubmission,
        addExamination,
        updateExamination,
        duplicateExamination,
        deleteExamination,
        addQuestion,
        addQuestionsBulk,
        updateQuestion,
        deleteQuestion,
        reorderExamQuestions,
        acknowledgeLiveFlag,
        sendCalmReminder,
        updateStudentResult,
        togglePublishResults,
        setAutoReleaseResults,
        addActivity,
        inviteAdminUser,
        toggleAdminUserStatus,
        addInstitution,
        toggleInstitutionStatus,
        updatePlatformSettings,
      }}
    >
      {children}
    </PariksharthiContext.Provider>
  );
}

export function usePariksharthi() {
  const ctx = useContext(PariksharthiContext);
  if (!ctx) throw new Error('usePariksharthi must be used inside PariksharthiProvider');
  return ctx;
}

