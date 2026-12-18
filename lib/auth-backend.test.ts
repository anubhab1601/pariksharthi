import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  authenticateUserPersistent,
  createFacultyAccountByAdminPersistent,
  decodeFirebaseProfilePhotoUrl,
  encodeFirebaseProfilePhotoUrl,
  registerStudentAccountPersistent,
  resetAuthStoreForTests,
  signSessionToken,
  updateAuthenticatedUserProfile,
  verifySessionToken,
} from './auth-backend';

function cleanupTestAuthFiles(filename: string) {
  const localPath = path.resolve(process.cwd(), '.pariksharthi-data', filename);
  const tmpPath = path.resolve(os.tmpdir(), `pariksharthi-${filename}`);
  if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
}

test('encodeFirebaseProfilePhotoUrl and decodeFirebaseProfilePhotoUrl round-trip faculty and student metadata', () => {
  const teacherUrl = encodeFirebaseProfilePhotoUrl({
    role: 'teacher',
    department: 'Computer Science & Engineering',
    status: 'Active',
    createdAt: 1700000000000,
  });
  const decodedTeacher = decodeFirebaseProfilePhotoUrl(teacherUrl);
  assert.deepEqual(decodedTeacher, {
    role: 'teacher',
    department: 'Computer Science & Engineering',
    registrationNumber: undefined,
    status: 'Active',
    createdAt: 1700000000000,
  });

  const studentUrl = encodeFirebaseProfilePhotoUrl({
    role: 'student',
    department: 'B.Tech',
    registrationNumber: '2201020099',
    status: 'Active',
    createdAt: 1700000005000,
  });
  const decodedStudent = decodeFirebaseProfilePhotoUrl(studentUrl);
  assert.deepEqual(decodedStudent, {
    role: 'student',
    department: 'B.Tech',
    registrationNumber: '2201020099',
    status: 'Active',
    createdAt: 1700000005000,
  });
});

test('session tokens remain valid across server memory resets via deterministic signing secret', () => {
  process.env.AUTH_STORE_FILENAME = 'test-session-persist.json';
  cleanupTestAuthFiles('test-session-persist.json');
  resetAuthStoreForTests();

  const token = signSessionToken({
    id: 'fac-123',
    email: 'kavita@cgu-odisha.ac.in',
    role: 'teacher',
    name: 'Dr. Kavita Nair',
    department: 'Computer Science',
  });

  // Simulate full server restart clearing in-memory cache and disk files
  resetAuthStoreForTests();
  cleanupTestAuthFiles('test-session-persist.json');

  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.email, 'kavita@cgu-odisha.ac.in');
  assert.equal(verified.role, 'teacher');
  assert.equal(verified.name, 'Dr. Kavita Nair');
});

test('faculty and student accounts persist in Firebase Auth and auto-recover after disk wipe', async () => {
  process.env.AUTH_STORE_FILENAME = 'test-cloud-recovery.json';
  cleanupTestAuthFiles('test-cloud-recovery.json');
  resetAuthStoreForTests();

  const firebaseUsers = new Map<
    string,
    { localId: string; email: string; password: string; displayName: string; photoUrl: string }
  >();

  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    const endpoint = String(url);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, string>;

    if (endpoint.includes('accounts:signUp')) {
      const email = body.email.toLowerCase();
      if (firebaseUsers.has(email)) {
        return new Response(JSON.stringify({ error: { message: 'EMAIL_EXISTS' } }), { status: 400 });
      }
      const localId = `uid-${firebaseUsers.size + 1}`;
      firebaseUsers.set(email, {
        localId,
        email,
        password: body.password,
        displayName: '',
        photoUrl: '',
      });
      return new Response(JSON.stringify({ idToken: `tok-${email}`, localId, email }), { status: 200 });
    }

    if (endpoint.includes('accounts:update')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      if (!u) return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
      if (body.displayName) u.displayName = body.displayName;
      if (body.photoUrl) u.photoUrl = body.photoUrl;
      if (body.password) u.password = body.password;
      return new Response(JSON.stringify({ localId: u.localId, email: u.email }), { status: 200 });
    }

    if (endpoint.includes('accounts:signInWithPassword')) {
      const email = body.email.toLowerCase();
      const u = firebaseUsers.get(email);
      if (!u || u.password !== body.password) {
        return new Response(JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          idToken: `tok-${email}`,
          localId: u.localId,
          email: u.email,
          displayName: u.displayName,
        }),
        { status: 200 }
      );
    }

    if (endpoint.includes('accounts:lookup')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      if (!u) return new Response(JSON.stringify({ users: [] }), { status: 200 });
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: u.localId,
              email: u.email,
              displayName: u.displayName,
              photoUrl: u.photoUrl,
            },
          ],
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  // 1. Admin adds a faculty member & Student registers
  const facultyRes = await createFacultyAccountByAdminPersistent(
    {
      name: 'Prof. Rajesh Patnaik',
      email: 'rajesh@cgu-odisha.ac.in',
      password: 'FacultyPass#2026',
      department: 'Computer Science',
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(facultyRes.user?.role, 'teacher');

  const studentRes = await registerStudentAccountPersistent(
    {
      name: 'Ananya Sahoo',
      email: 'ananya@cgu-odisha.ac.in',
      registrationNumber: '2201020114',
      password: 'StudentPass#2026',
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(studentRes.user?.role, 'student');

  // 2. Simulate full container/disk wipe (ephemeral storage deleted)
  resetAuthStoreForTests();
  cleanupTestAuthFiles('test-cloud-recovery.json');

  // 3. Both Professor and Student log in seamlessly from Firebase Auth cloud backup
  const facultyLogin = await authenticateUserPersistent(
    { email: 'rajesh@cgu-odisha.ac.in', password: 'FacultyPass#2026' },
    { fetchImpl: mockFetch }
  );
  assert.ok(facultyLogin.user && facultyLogin.token);
  assert.equal(facultyLogin.user.role, 'teacher');
  assert.equal(facultyLogin.user.department, 'Computer Science');
  assert.equal(facultyLogin.user.name, 'Prof. Rajesh Patnaik');

  const studentLogin = await authenticateUserPersistent(
    { email: 'ananya@cgu-odisha.ac.in', password: 'StudentPass#2026' },
    { fetchImpl: mockFetch }
  );
  assert.ok(studentLogin.user && studentLogin.token);
  assert.equal(studentLogin.user.role, 'student');
  assert.equal(studentLogin.user.registrationNumber, '2201020114');
  assert.equal(studentLogin.user.name, 'Ananya Sahoo');

  cleanupTestAuthFiles('test-cloud-recovery.json');
});

test('admin set_role and cached faculty sync repair misclassified faculty accounts without affecting registered students', async () => {
  process.env.AUTH_STORE_FILENAME = 'test-role-repair.json';
  cleanupTestAuthFiles('test-role-repair.json');
  resetAuthStoreForTests();

  const firebaseUsers = new Map<
    string,
    { localId: string; email: string; password: string; displayName: string; photoUrl: string }
  >([
    [
      'legacy.prof@cgu-odisha.ac.in',
      {
        localId: 'uid-legacy-prof',
        email: 'legacy.prof@cgu-odisha.ac.in',
        password: 'ProfPassword#1',
        displayName: 'Shatarupa',
        photoUrl: '',
      },
    ],
  ]);

  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    const endpoint = String(url);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, string>;

    if (endpoint.includes('accounts:signUp')) {
      const email = body.email.toLowerCase();
      if (firebaseUsers.has(email)) {
        return new Response(JSON.stringify({ error: { message: 'EMAIL_EXISTS' } }), { status: 400 });
      }
      const localId = `uid-${firebaseUsers.size + 1}`;
      firebaseUsers.set(email, {
        localId,
        email,
        password: body.password,
        displayName: '',
        photoUrl: '',
      });
      return new Response(JSON.stringify({ idToken: `tok-${email}`, localId, email }), { status: 200 });
    }

    if (endpoint.includes('accounts:update')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      if (!u) return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
      if (body.displayName) u.displayName = body.displayName;
      if (body.photoUrl) u.photoUrl = body.photoUrl;
      return new Response(JSON.stringify({ localId: u.localId, email: u.email }), { status: 200 });
    }

    if (endpoint.includes('accounts:signInWithPassword')) {
      const email = body.email.toLowerCase();
      const u = firebaseUsers.get(email);
      if (!u || u.password !== body.password) {
        return new Response(JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          idToken: `tok-${email}`,
          localId: u.localId,
          email: u.email,
          displayName: u.displayName,
        }),
        { status: 200 }
      );
    }

    if (endpoint.includes('accounts:lookup')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      if (!u) return new Response(JSON.stringify({ users: [] }), { status: 200 });
      return new Response(
        JSON.stringify({
          users: [{ localId: u.localId, email: u.email, displayName: u.displayName, photoUrl: u.photoUrl }],
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  const { syncCachedFacultyRolesByAdmin, updateManagedUserByAdmin } = await import('./auth-backend');

  // Legacy faculty without photoUrl recovers initially as student
  const initialLogin = await authenticateUserPersistent(
    { email: 'legacy.prof@cgu-odisha.ac.in', password: 'ProfPassword#1' },
    { fetchImpl: mockFetch }
  );
  assert.equal(initialLogin.user?.role, 'student');

  // Registered student with roll number stays student even if synced
  const realStudent = await registerStudentAccountPersistent(
    {
      name: '2401020323',
      email: '2401020323@cgu-odisha.ac.in',
      registrationNumber: '2401020323',
      password: 'StudentPassword#1',
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(realStudent.user?.role, 'student');

  // Admin cached directory sync restores legacy faculty without touching real registered student
  const syncedList = syncCachedFacultyRolesByAdmin([
    { email: 'legacy.prof@cgu-odisha.ac.in', role: 'teacher', department: 'CSE' },
    { email: '2401020323@cgu-odisha.ac.in', role: 'teacher', department: 'CSE' },
  ]);
  const repairedProf = syncedList.find((u) => u.email === 'legacy.prof@cgu-odisha.ac.in');
  const keptStudent = syncedList.find((u) => u.email === '2401020323@cgu-odisha.ac.in');
  assert.equal(repairedProf?.role, 'teacher');
  assert.equal(repairedProf?.department, 'CSE');
  assert.equal(keptStudent?.role, 'student');

  // Admin can also manually toggle roles via set_role
  const toggled = updateManagedUserByAdmin({
    userId: repairedProf!.id,
    action: 'set_role',
    role: 'student',
  });
  assert.equal(toggled.user?.role, 'student');

  // Re-adding via Add Faculty upgrades the student record cleanly to teacher without 409 error
  const reAdded = await createFacultyAccountByAdminPersistent(
    {
      name: 'Prof. Shatarupa',
      email: 'legacy.prof@cgu-odisha.ac.in',
      password: 'ProfPassword#1',
      department: 'Computer Science & Engineering',
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(reAdded.user?.role, 'teacher');

  const finalLogin = await authenticateUserPersistent(
    { email: 'legacy.prof@cgu-odisha.ac.in', password: 'ProfPassword#1' },
    { fetchImpl: mockFetch }
  );
  assert.equal(finalLogin.user?.role, 'teacher');

  cleanupTestAuthFiles('test-role-repair.json');
});

test('numeric student email infers registrationNumber without duplicating name, and updateAuthenticatedUserProfile persists changes', async () => {
  process.env.AUTH_STORE_FILENAME = 'test-profile-inference.json';
  cleanupTestAuthFiles('test-profile-inference.json');
  resetAuthStoreForTests();

  const firebaseUsers = new Map<
    string,
    { localId: string; email: string; password: string; displayName: string; photoUrl: string }
  >([
    [
      '2401020323@cgu-odisha.ac.in',
      {
        localId: 'uid-numeric-student',
        email: '2401020323@cgu-odisha.ac.in',
        password: 'StudentPass#123',
        displayName: '',
        photoUrl: '',
      },
    ],
  ]);

  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    const endpoint = String(url);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, string>;
    if (endpoint.includes('accounts:signInWithPassword')) {
      const email = body.email.toLowerCase();
      const u = firebaseUsers.get(email);
      if (!u || u.password !== body.password) {
        return new Response(JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({ idToken: `tok-${email}`, localId: u.localId, email: u.email, displayName: u.displayName }),
        { status: 200 }
      );
    }
    if (endpoint.includes('accounts:lookup')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      return new Response(
        JSON.stringify({ users: u ? [{ localId: u.localId, email: u.email, displayName: u.displayName, photoUrl: u.photoUrl }] : [] }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  try {
    const login = await authenticateUserPersistent(
      { email: '2401020323@cgu-odisha.ac.in', password: 'StudentPass#123' },
      { fetchImpl: mockFetch }
    );
    assert.ok(login.user && login.token);
    assert.equal(login.user.role, 'student');
    assert.equal(login.user.registrationNumber, '2401020323');
    assert.equal(login.user.name, 'Student');

    const updated = updateAuthenticatedUserProfile({
      actor: login.user,
      name: 'Priyanshu Mahapatra',
      registrationNumber: '2401020323',
      department: 'B.Tech CSE',
    });
    assert.ok(updated.user && updated.token);
    assert.equal(updated.user.name, 'Priyanshu Mahapatra');
    assert.equal(updated.user.registrationNumber, '2401020323');
    assert.equal(updated.user.department, 'B.Tech CSE');

    const verified = verifySessionToken(updated.token);
    assert.ok(verified);
    assert.equal(verified.name, 'Priyanshu Mahapatra');
    assert.equal(verified.registrationNumber, '2401020323');
  } finally {
    resetAuthStoreForTests();
    cleanupTestAuthFiles('test-profile-inference.json');
    delete process.env.AUTH_STORE_FILENAME;
  }
});

test('authenticateUserPersistent recovers real student displayName from Firebase Auth when local record has regNo as name', async () => {
  process.env.AUTH_STORE_FILENAME = 'test-firebase-name-recover.json';
  cleanupTestAuthFiles('test-firebase-name-recover.json');
  resetAuthStoreForTests();

  const firebaseUsers = new Map<
    string,
    { localId: string; email: string; password: string; displayName: string; photoUrl: string }
  >();

  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    const endpoint = String(url);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, string>;

    if (endpoint.includes('accounts:signUp')) {
      const email = body.email.toLowerCase();
      const localId = `uid-recover-${firebaseUsers.size + 1}`;
      firebaseUsers.set(email, {
        localId,
        email,
        password: body.password,
        displayName: '',
        photoUrl: '',
      });
      return new Response(JSON.stringify({ idToken: `tok-${email}`, localId, email }), { status: 200 });
    }
    if (endpoint.includes('accounts:update')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      if (!u) return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
      if (body.displayName) u.displayName = body.displayName;
      if (body.photoUrl) u.photoUrl = body.photoUrl;
      return new Response(JSON.stringify({ localId: u.localId, email: u.email }), { status: 200 });
    }
    if (endpoint.includes('accounts:signInWithPassword')) {
      const email = body.email.toLowerCase();
      const u = firebaseUsers.get(email);
      if (!u || u.password !== body.password) {
        return new Response(JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({ idToken: `tok-${email}`, localId: u.localId, email: u.email, displayName: u.displayName }),
        { status: 200 }
      );
    }
    if (endpoint.includes('accounts:lookup')) {
      const email = String(body.idToken || '').replace(/^tok-/, '');
      const u = firebaseUsers.get(email);
      return new Response(
        JSON.stringify({
          users: u ? [{ localId: u.localId, email: u.email, displayName: u.displayName, photoUrl: u.photoUrl }] : [],
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  try {
    // Student registered initially with regNo in name field
    const reg = await registerStudentAccountPersistent(
      {
        name: '2401020323',
        email: '2401020323@cgu-odisha.ac.in',
        registrationNumber: '2401020323',
        password: 'RecoverPass#1',
      },
      { fetchImpl: mockFetch }
    );
    assert.equal(reg.user?.name, 'Student');

    // Simulate real displayName present in Firebase Auth (e.g. updated via Firebase client or another session)
    const fb = firebaseUsers.get('2401020323@cgu-odisha.ac.in');
    assert.ok(fb);
    fb.displayName = 'Rohan Das';

    const recovered = await authenticateUserPersistent(
      { email: '2401020323@cgu-odisha.ac.in', password: 'RecoverPass#1' },
      { fetchImpl: mockFetch }
    );
    assert.equal(recovered.user?.name, 'Rohan Das');
    assert.equal(recovered.user?.registrationNumber, '2401020323');

    const { findStudentIdentityFromAccount } = await import('./auth-backend');
    const found = findStudentIdentityFromAccount({ rollNo: '2401020323' });
    assert.deepEqual(found, { name: 'Rohan Das', registrationNumber: '2401020323' });
  } finally {
    resetAuthStoreForTests();
    cleanupTestAuthFiles('test-firebase-name-recover.json');
    delete process.env.AUTH_STORE_FILENAME;
  }
});
