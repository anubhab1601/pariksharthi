import { initializeApp, getApps, getApp, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type Auth,
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDyXuuOjT5Dyo7_8yrYISmQwNGj403_Gtw',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'pariksharthi.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'pariksharthi',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'pariksharthi.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '83671714208',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:83671714208:web:309a39fd79bf5c346ebcc5',
};

const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth: Auth = getAuth(app);

let cachedDb: Firestore | null = null;

async function getLazyFirestore(): Promise<{
  db: Firestore;
  firestore: typeof import('firebase/firestore');
}> {
  const firestore = await import('firebase/firestore');
  if (!cachedDb) {
    cachedDb = firestore.getFirestore(app);
  }
  return { db: cachedDb, firestore };
}

/**
 * Provisions a Faculty Email/Password account in Firebase Auth using an isolated
 * secondary Firebase app instance so the currently signed-in Admin session is unaffected.
 */
export async function createFacultyFirebaseAccount(
  email: string,
  password: string,
  displayName: string
): Promise<void> {
  const secondaryName = `faculty-provision-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    await updateProfile(cred.user, { displayName });
    await signOut(secondaryAuth).catch(() => {});
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;

export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined' || connectionChecked) return;
  connectionChecked = true;
  try {
    const { db, firestore } = await getLazyFirestore();
    await firestore.getDocFromServer(firestore.doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

export interface FirestoreUserProfilePayload {
  displayName: string;
  role: 'student' | 'teacher';
  institution: string;
  departmentOrCourse: string;
  semesterOrDesignation: string;
  rollOrEmployeeId: string;
  email: string;
  notifyExamPublished?: boolean;
  notifyReminders?: boolean;
  emailSummaryOnComplete?: boolean;
}

export async function loadUserProfileFromFirestore(
  uid: string
): Promise<{ role?: 'student' | 'teacher'; displayName?: string; institution?: string } | null> {
  if (!auth.currentUser || !uid) return null;
  const path = `users/${uid}`;
  try {
    const { db, firestore } = await getLazyFirestore();
    const snap = await firestore.getDoc(firestore.doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      role: data.role === 'teacher' ? 'teacher' : 'student',
      displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
      institution: typeof data.institution === 'string' ? data.institution : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfileToFirestore(
  uid: string,
  payload: FirestoreUserProfilePayload
): Promise<void> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;

  // Enforce volumetric bounds matching firebase-blueprint.json
  const safeDisplayName = payload.displayName.trim().slice(0, 120) || 'PARIKSHARTHI User';
  const safeInstitution =
    payload.institution.trim().slice(0, 160) || 'C. V. Raman Global University';
  const safeDept = payload.departmentOrCourse.trim().slice(0, 120) || 'Computer Science';
  const safeSemOrDesig = payload.semesterOrDesignation.trim().slice(0, 120) || 'Semester V';
  const safeIdCode = payload.rollOrEmployeeId.trim().slice(0, 64) || 'CS2024014';
  const safeEmail = (payload.email || auth.currentUser.email || '').trim().slice(0, 160);

  const { db, firestore } = await getLazyFirestore();

  try {
    const userRef = firestore.doc(db, 'users', uid);
    const existing = await firestore.getDoc(userRef);
    await firestore.setDoc(
      userRef,
      {
        uid,
        displayName: safeDisplayName,
        role: payload.role === 'teacher' ? 'teacher' : 'student',
        institution: safeInstitution,
        departmentOrCourse: safeDept,
        semesterOrDesignation: safeSemOrDesig,
        rollOrEmployeeId: safeIdCode,
        onboardingCompleted: true,
        createdAt: existing.exists() ? existing.data().createdAt : firestore.serverTimestamp(),
        updatedAt: firestore.serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  try {
    await firestore.setDoc(
      firestore.doc(db, 'users', uid, 'private', 'info'),
      {
        uid,
        email: safeEmail,
        notifyExamPublished: payload.notifyExamPublished ?? true,
        notifyReminders: payload.notifyReminders ?? true,
        emailSummaryOnComplete: payload.emailSummaryOnComplete ?? true,
        updatedAt: firestore.serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}
