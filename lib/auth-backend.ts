import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  extractRegNoFromStudentEmail,
  isNamePlaceholderOrRegNo,
} from './candidate-label';
import {
  fsBatchWrite,
  fsGetDoc,
  fsListCollection,
  fsSetDoc,
  isFirestoreBackendConfigured,
  sanitizeFirestoreDocId,
  type FirestoreBatchWriteOp,
} from './firestore-backend';

export const CGU_EMAIL_DOMAIN = '@cgu-odisha.ac.in';
export const UNIVERSITY_NAME = 'C. V. Raman Global University';

const DEFAULT_FIREBASE_API_KEY = 'AIzaSyDyXuuOjT5Dyo7_8yrYISmQwNGj403_Gtw';
const DEFAULT_FIREBASE_PROJECT_ID = 'pariksharthi';
const SESSION_EXPIRY_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type AuthRole = 'student' | 'teacher' | 'admin';

export interface AuthUserRecord {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  university: string;
  registrationNumber?: string;
  department?: string;
  status: 'Active' | 'Deactivated';
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
}

export interface PublicAuthUser {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  university: string;
  registrationNumber?: string;
  department?: string;
  status: 'Active' | 'Deactivated';
  createdAt: number;
}

interface AuthSessionPayload {
  sub: string;
  email: string;
  role: AuthRole;
  name?: string;
  department?: string;
  registrationNumber?: string;
  iat: number;
  exp: number;
}

interface AuthStore {
  usersByEmail: Map<string, AuthUserRecord>;
  claimedAdmin: AuthUserRecord | null;
  deletedEmails: Set<string>;
  sessionSecret: string;
  loadedMtimeMs: number;
}

interface PersistedAuthData {
  users: AuthUserRecord[];
  claimedAdmin: AuthUserRecord | null;
  deletedEmails?: string[];
}

interface FirebaseDecodedProfileMeta {
  role: AuthRole;
  department?: string;
  registrationNumber?: string;
  status?: 'Active' | 'Deactivated';
  createdAt?: number;
}

declare global {
  var __pariksharthiAuthStore: AuthStore | undefined;
}

function getFirebaseApiKey(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || DEFAULT_FIREBASE_API_KEY;
}

function getFirebaseProjectId(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;
}

function resolveDeterministicSessionSecret(): string {
  const configured = process.env.AUTH_SESSION_SECRET?.trim();
  if (configured) return configured;

  const seed = [
    process.env.APP_ID?.trim() || '',
    getFirebaseProjectId(),
    getFirebaseApiKey(),
    'pariksharthi-cgu-session-v1',
  ].join(':');

  return crypto
    .createHmac('sha256', 'pariksharthi-cgu-persistent-session-key')
    .update(seed)
    .digest('hex');
}

function getAuthStoreFilePath(): string {
  const baseDir = path.resolve(process.cwd(), '.pariksharthi-data');
  const fileName = process.env.AUTH_STORE_FILENAME?.trim()
    ? path.basename(process.env.AUTH_STORE_FILENAME.trim())
    : 'accounts.json';
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return path.join(baseDir, 'accounts.json');
  }
  return resolved;
}

function getLegacyTmpAuthStorePath(): string {
  const baseDir = path.resolve(os.tmpdir());
  const fileName = process.env.AUTH_STORE_FILENAME?.trim()
    ? `pariksharthi-${path.basename(process.env.AUTH_STORE_FILENAME.trim())}`
    : 'pariksharthi-cgu-auth-store.json';
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return path.join(baseDir, 'pariksharthi-cgu-auth-store.json');
  }
  return resolved;
}

function writeAtomicJsonFile(filePath: string, serialized: string): number {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return fs.statSync(filePath).mtimeMs;
}

function persistAuthStore(store: AuthStore): void {
  const payload: PersistedAuthData = {
    users: Array.from(store.usersByEmail.values()),
    claimedAdmin: store.claimedAdmin,
    deletedEmails: Array.from(store.deletedEmails.values()),
  };
  const serialized = JSON.stringify(payload, null, 2);

  try {
    const filePath = getAuthStoreFilePath();
    store.loadedMtimeMs = writeAtomicJsonFile(filePath, serialized);
  } catch {
    // Keep operating even if workspace path is read-only
  }

  try {
    const tmpMirrorPath = getLegacyTmpAuthStorePath();
    writeAtomicJsonFile(tmpMirrorPath, serialized);
  } catch {
    // Ignore tmp mirror errors
  }
}

function loadParsedAuthData(store: AuthStore, raw: string): boolean {
  if (!raw.trim()) return false;
  const parsed = JSON.parse(raw) as Partial<PersistedAuthData>;

  const nextMap = new Map<string, AuthUserRecord>();
  if (Array.isArray(parsed.users)) {
    for (const u of parsed.users) {
      if (u && typeof u.email === 'string' && typeof u.passwordHash === 'string') {
        nextMap.set(u.email.trim().toLowerCase(), u);
      }
    }
  }
  store.usersByEmail = nextMap;
  store.claimedAdmin =
    parsed.claimedAdmin && typeof parsed.claimedAdmin.email === 'string'
      ? parsed.claimedAdmin
      : null;
  store.deletedEmails = new Set(
    Array.isArray(parsed.deletedEmails)
      ? parsed.deletedEmails
          .filter((e): e is string => typeof e === 'string')
          .map((e) => e.trim().toLowerCase())
      : []
  );
  return true;
}

function syncAuthStoreFromDisk(store: AuthStore): void {
  try {
    const filePath = getAuthStoreFilePath();
    if (!fs.existsSync(filePath)) {
      const legacyPath = getLegacyTmpAuthStorePath();
      if (fs.existsSync(legacyPath)) {
        const legacyRaw = fs.readFileSync(legacyPath, 'utf8');
        if (loadParsedAuthData(store, legacyRaw)) {
          persistAuthStore(store);
        }
      }
      return;
    }
    const stat = fs.statSync(filePath);
    if (stat.mtimeMs === store.loadedMtimeMs) return;

    const raw = fs.readFileSync(filePath, 'utf8');
    if (loadParsedAuthData(store, raw)) {
      store.loadedMtimeMs = stat.mtimeMs;
    }
  } catch {
    // Ignore malformed file and keep current store
  }
}

function getAuthStore(): AuthStore {
  if (!globalThis.__pariksharthiAuthStore) {
    const initial: AuthStore = {
      usersByEmail: new Map<string, AuthUserRecord>(),
      claimedAdmin: null,
      deletedEmails: new Set<string>(),
      sessionSecret: resolveDeterministicSessionSecret(),
      loadedMtimeMs: -1,
    };
    syncAuthStoreFromDisk(initial);
    globalThis.__pariksharthiAuthStore = initial;
  } else {
    syncAuthStoreFromDisk(globalThis.__pariksharthiAuthStore);
  }
  return globalThis.__pariksharthiAuthStore;
}

export function resetAuthStoreForTests(): void {
  globalThis.__pariksharthiAuthStore = undefined;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailFormat(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && normalized.length <= 160;
}

export function isValidCguEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[a-z0-9._%+-]+@cgu-odisha\.ac\.in$/.test(normalized) && normalized.length <= 160;
}

export function encodeFirebaseProfilePhotoUrl(meta: FirebaseDecodedProfileMeta): string {
  const params = new URLSearchParams();
  params.set('v', '1');
  params.set('role', meta.role);
  if (meta.department) params.set('dept', meta.department.slice(0, 120));
  if (meta.registrationNumber) params.set('reg', meta.registrationNumber.slice(0, 64));
  if (meta.status) params.set('st', meta.status);
  if (meta.createdAt) params.set('cat', String(meta.createdAt));
  return `https://pariksharthi.firebaseapp.com/profile?${params.toString()}`;
}

export function decodeFirebaseProfilePhotoUrl(
  photoUrl: string | null | undefined
): FirebaseDecodedProfileMeta | null {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  try {
    const parsed = new URL(photoUrl);
    if (
      parsed.hostname !== 'pariksharthi.firebaseapp.com' ||
      parsed.pathname !== '/profile'
    ) {
      return null;
    }
    const roleParam = parsed.searchParams.get('role');
    if (roleParam !== 'student' && roleParam !== 'teacher' && roleParam !== 'admin') {
      return null;
    }
    const statusParam = parsed.searchParams.get('st');
    const createdParam = Number(parsed.searchParams.get('cat') || '0');
    return {
      role: roleParam,
      department: parsed.searchParams.get('dept') || undefined,
      registrationNumber: parsed.searchParams.get('reg') || undefined,
      status: statusParam === 'Deactivated' ? 'Deactivated' : 'Active',
      createdAt: Number.isFinite(createdParam) && createdParam > 0 ? createdParam : undefined,
    };
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function toPublicUser(record: AuthUserRecord): PublicAuthUser {
  const inferredRegNo =
    record.role === 'student'
      ? record.registrationNumber?.trim() ||
        extractRegNoFromStudentEmail(record.email) ||
        undefined
      : record.registrationNumber;
  const resolvedName =
    record.role === 'student' &&
    isNamePlaceholderOrRegNo(record.name, inferredRegNo, record.email)
      ? 'Student'
      : record.name;
  return {
    id: record.id,
    name: resolvedName,
    email: record.email,
    role: record.role,
    university: record.university,
    registrationNumber: inferredRegNo,
    department: record.department,
    status: record.status,
    createdAt: record.createdAt,
  };
}

function getEnvAdminCredentials(): { email: string; password: string } | null {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return null;
  if (!isValidEmailFormat(email)) return null;
  return { email, password };
}

async function firebasePostJson<T>(
  endpoint: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; data: T | null; errorMessage?: string }> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey || process.env.DISABLE_FIREBASE_AUTH_SYNC === '1') {
    return { ok: false, status: 0, data: null };
  }
  try {
    const res = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/${endpoint}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );
    const json = (await res.json().catch(() => null)) as
      | (T & { error?: { message?: string } })
      | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: json,
        errorMessage: json?.error?.message,
      };
    }
    return { ok: true, status: res.status, data: json };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function firebaseCreateOrSyncAccount(input: {
  email: string;
  password: string;
  displayName: string;
  metadata: FirebaseDecodedProfileMeta;
  fetchImpl?: typeof fetch;
}): Promise<{ status: 'created' | 'synced' | 'email_exists_mismatch' | 'unavailable'; uid?: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const photoUrl = encodeFirebaseProfilePhotoUrl(input.metadata);

  const signUp = await firebasePostJson<{ idToken?: string; localId?: string }>(
    'accounts:signUp',
    {
      email: input.email,
      password: input.password,
      returnSecureToken: true,
    },
    fetchImpl
  );

  if (signUp.ok && signUp.data?.idToken) {
    await firebasePostJson(
      'accounts:update',
      {
        idToken: signUp.data.idToken,
        displayName: input.displayName,
        photoUrl,
        returnSecureToken: false,
      },
      fetchImpl
    );
    return { status: 'created', uid: signUp.data.localId };
  }

  if (signUp.errorMessage === 'EMAIL_EXISTS') {
    const signIn = await firebasePostJson<{ idToken?: string; localId?: string }>(
      'accounts:signInWithPassword',
      {
        email: input.email,
        password: input.password,
        returnSecureToken: true,
      },
      fetchImpl
    );
    if (signIn.ok && signIn.data?.idToken) {
      await firebasePostJson(
        'accounts:update',
        {
          idToken: signIn.data.idToken,
          displayName: input.displayName,
          photoUrl,
          returnSecureToken: false,
        },
        fetchImpl
      );
      return { status: 'synced', uid: signIn.data.localId };
    }
    return { status: 'email_exists_mismatch' };
  }

  return { status: 'unavailable' };
}

async function firebaseSyncProfileMetadata(input: {
  email: string;
  password: string;
  displayName: string;
  metadata: FirebaseDecodedProfileMeta;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const signIn = await firebasePostJson<{ idToken?: string }>(
    'accounts:signInWithPassword',
    {
      email: input.email,
      password: input.password,
      returnSecureToken: true,
    },
    fetchImpl
  );
  if (!signIn.ok || !signIn.data?.idToken) return false;

  const updated = await firebasePostJson(
    'accounts:update',
    {
      idToken: signIn.data.idToken,
      displayName: input.displayName,
      photoUrl: encodeFirebaseProfilePhotoUrl(input.metadata),
      returnSecureToken: false,
    },
    fetchImpl
  );
  return updated.ok;
}

async function firebaseRecoverAccountOnSignIn(input: {
  email: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; uid: string; email: string; displayName: string; photoUrl?: string; disabled?: boolean }
  | { ok: false; reason: 'invalid_credentials' | 'disabled' | 'unavailable' }
> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const signIn = await firebasePostJson<{
    idToken?: string;
    localId?: string;
    email?: string;
    displayName?: string;
  }>(
    'accounts:signInWithPassword',
    {
      email: input.email,
      password: input.password,
      returnSecureToken: true,
    },
    fetchImpl
  );

  if (!signIn.ok || !signIn.data?.idToken) {
    if (signIn.errorMessage === 'USER_DISABLED') {
      return { ok: false, reason: 'disabled' };
    }
    if (signIn.status >= 400 && signIn.status < 500) {
      return { ok: false, reason: 'invalid_credentials' };
    }
    return { ok: false, reason: 'unavailable' };
  }

  const lookup = await firebasePostJson<{
    users?: Array<{
      localId?: string;
      email?: string;
      displayName?: string;
      photoUrl?: string;
      disabled?: boolean;
    }>;
  }>('accounts:lookup', { idToken: signIn.data.idToken }, fetchImpl);

  const profile = lookup.ok ? lookup.data?.users?.[0] : undefined;
  if (profile?.disabled) {
    return { ok: false, reason: 'disabled' };
  }

  return {
    ok: true,
    uid: profile?.localId || signIn.data.localId || '',
    email: normalizeEmail(profile?.email || signIn.data.email || input.email),
    displayName: profile?.displayName || signIn.data.displayName || '',
    photoUrl: profile?.photoUrl,
    disabled: profile?.disabled,
  };
}

async function firebaseUpdateAccountPassword(input: {
  email: string;
  currentPassword: string;
  newPassword: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const signIn = await firebasePostJson<{ idToken?: string }>(
    'accounts:signInWithPassword',
    {
      email: input.email,
      password: input.currentPassword,
      returnSecureToken: true,
    },
    fetchImpl
  );
  if (!signIn.ok || !signIn.data?.idToken) return;
  await firebasePostJson(
    'accounts:update',
    {
      idToken: signIn.data.idToken,
      password: input.newPassword,
      returnSecureToken: false,
    },
    fetchImpl
  );
}

export function getAdminSetupStatus(): {
  configured: boolean;
  envManaged: boolean;
} {
  const envAdmin = getEnvAdminCredentials();
  if (envAdmin) {
    return { configured: true, envManaged: true };
  }
  const store = getAuthStore();
  return {
    configured: Boolean(store.claimedAdmin),
    envManaged: false,
  };
}

export function signSessionToken(user: Pick<PublicAuthUser, 'id' | 'email' | 'role' | 'name' | 'department' | 'registrationNumber'>): string {
  const store = getAuthStore();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AuthSessionPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    department: user.department,
    registrationNumber: user.registrationNumber,
    iat: nowSec,
    exp: nowSec + SESSION_EXPIRY_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): PublicAuthUser | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const store = getAuthStore();
  const expectedSig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');

  if (!timingSafeCompareStrings(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as AuthSessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.exp || parsed.exp < nowSec) return null;

    const normalizedEmail = normalizeEmail(parsed.email || '');
    if (store.deletedEmails.has(normalizedEmail)) return null;

    if (parsed.role === 'admin') {
      const envAdmin = getEnvAdminCredentials();
      if (envAdmin && envAdmin.email === normalizedEmail) {
        return {
          id: 'admin-primary',
          name: 'System Administrator',
          email: envAdmin.email,
          role: 'admin',
          university: UNIVERSITY_NAME,
          department: 'Administration',
          status: 'Active',
          createdAt: 0,
        };
      }
      if (store.claimedAdmin && store.claimedAdmin.email === normalizedEmail) {
        return toPublicUser(store.claimedAdmin);
      }
      // Preserve valid signed admin token across stateless instance restarts
      if (parsed.sub && normalizedEmail) {
        return {
          id: parsed.sub,
          name: parsed.name || 'System Administrator',
          email: normalizedEmail,
          role: 'admin',
          university: UNIVERSITY_NAME,
          department: 'Administration',
          status: 'Active',
          createdAt: parsed.iat ? parsed.iat * 1000 : 0,
        };
      }
      return null;
    }

    const record = store.usersByEmail.get(normalizedEmail);
    if (record) {
      if (record.status !== 'Active') return null;
      return toPublicUser(record);
    }

    // Preserve valid HMAC-signed student/faculty sessions across stateless container restarts
    if (parsed.sub && normalizedEmail && (parsed.role === 'teacher' || parsed.role === 'student')) {
      const fallbackRegNo =
        parsed.role === 'student'
          ? parsed.registrationNumber?.trim() ||
            extractRegNoFromStudentEmail(normalizedEmail) ||
            undefined
          : parsed.registrationNumber;
      return {
        id: parsed.sub,
        name: parsed.name || (parsed.role === 'teacher' ? 'Faculty Member' : 'Student'),
        email: normalizedEmail,
        role: parsed.role,
        university: UNIVERSITY_NAME,
        department: parsed.department || (parsed.role === 'teacher' ? 'Computer Science' : 'B.Tech'),
        registrationNumber: fallbackRegNo,
        status: 'Active',
        createdAt: parsed.iat ? parsed.iat * 1000 : Date.now(),
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function claimInitialAdmin(input: {
  email: string;
  password: string;
  name?: string;
}): { user?: PublicAuthUser; token?: string; error?: string; status?: number } {
  const envAdmin = getEnvAdminCredentials();
  if (envAdmin) {
    return {
      error: 'Administrator credentials are already configured via server environment.',
      status: 409,
    };
  }

  const store = getAuthStore();
  if (store.claimedAdmin) {
    return {
      error: 'An administrator account has already been configured. Please sign in.',
      status: 409,
    };
  }

  const email = normalizeEmail(input.email || '');
  const password = input.password || '';
  const name = (input.name || 'System Administrator').trim().slice(0, 120) || 'System Administrator';

  if (!isValidEmailFormat(email)) {
    return { error: 'Enter a valid administrator email address.', status: 400 };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'Administrator password must be between 8 and 128 characters.', status: 400 };
  }

  if (store.usersByEmail.has(email)) {
    return { error: 'This email is already registered under another role.', status: 409 };
  }

  const now = Date.now();
  const { salt, hash } = hashPassword(password);
  const record: AuthUserRecord = {
    id: 'admin-primary',
    name,
    email,
    role: 'admin',
    university: UNIVERSITY_NAME,
    department: 'Administration',
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    updatedAt: now,
  };

  store.claimedAdmin = record;
  store.deletedEmails.delete(email);
  persistAuthStore(store);
  const user = toPublicUser(record);
  const token = signSessionToken(user);
  return { user, token };
}

export async function claimInitialAdminPersistent(
  input: { email: string; password: string; name?: string },
  options?: { fetchImpl?: typeof fetch }
): Promise<{ user?: PublicAuthUser; token?: string; error?: string; status?: number }> {
  const local = claimInitialAdmin(input);
  if (local.error || !local.user) return local;

  await firebaseCreateOrSyncAccount({
    email: local.user.email,
    password: input.password,
    displayName: local.user.name,
    metadata: {
      role: 'admin',
      department: 'Administration',
      status: 'Active',
      createdAt: local.user.createdAt,
    },
    fetchImpl: options?.fetchImpl,
  }).catch(() => {});

  return local;
}

export function registerStudentAccount(input: {
  name: string;
  email: string;
  registrationNumber: string;
  password: string;
}): { user?: PublicAuthUser; token?: string; error?: string; status?: number } {
  const store = getAuthStore();
  const name = (input.name || '').trim().slice(0, 120);
  const email = normalizeEmail(input.email || '');
  const registrationNumber = (input.registrationNumber || '').trim().toUpperCase().slice(0, 64);
  const password = input.password || '';

  if (name.length < 2) {
    return { error: 'Please enter your full name.', status: 400 };
  }
  if (!isValidCguEmail(email)) {
    return {
      error: `CGU Mail ID must end with ${CGU_EMAIL_DOMAIN} (e.g. university_mail@cgu-odisha.ac.in).`,
      status: 400,
    };
  }
  if (registrationNumber.length < 3) {
    return { error: 'Please enter your valid University Registration Number.', status: 400 };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'Password must be between 8 and 128 characters long.', status: 400 };
  }

  const envAdmin = getEnvAdminCredentials();
  if (
    (envAdmin && envAdmin.email === email) ||
    (store.claimedAdmin && store.claimedAdmin.email === email) ||
    store.usersByEmail.has(email)
  ) {
    return {
      error: 'An account with this CGU Mail ID already exists. Please sign in instead.',
      status: 409,
    };
  }

  for (const existing of store.usersByEmail.values()) {
    if (
      existing.role === 'student' &&
      existing.registrationNumber?.toUpperCase() === registrationNumber
    ) {
      return {
        error: 'This University Registration Number is already registered.',
        status: 409,
      };
    }
  }

  const now = Date.now();
  const { salt, hash } = hashPassword(password);
  const record: AuthUserRecord = {
    id: `stu-${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    role: 'student',
    university: UNIVERSITY_NAME,
    registrationNumber,
    department: 'B.Tech',
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    updatedAt: now,
  };

  store.deletedEmails.delete(email);
  store.usersByEmail.set(email, record);
  persistAuthStore(store);
  const user = toPublicUser(record);
  const token = signSessionToken(user);
  return { user, token };
}

export async function registerStudentAccountPersistent(
  input: {
    name: string;
    email: string;
    registrationNumber: string;
    password: string;
  },
  options?: { fetchImpl?: typeof fetch }
): Promise<{ user?: PublicAuthUser; token?: string; error?: string; status?: number }> {
  const store = getAuthStore();
  const name = (input.name || '').trim().slice(0, 120);
  const email = normalizeEmail(input.email || '');
  const registrationNumber = (input.registrationNumber || '').trim().toUpperCase().slice(0, 64);
  const password = input.password || '';

  if (name.length < 2) {
    return { error: 'Please enter your full name.', status: 400 };
  }
  if (!isValidCguEmail(email)) {
    return {
      error: `CGU Mail ID must end with ${CGU_EMAIL_DOMAIN} (e.g. university_mail@cgu-odisha.ac.in).`,
      status: 400,
    };
  }
  if (registrationNumber.length < 3) {
    return { error: 'Please enter your valid University Registration Number.', status: 400 };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'Password must be between 8 and 128 characters long.', status: 400 };
  }

  const envAdmin = getEnvAdminCredentials();
  if (
    (envAdmin && envAdmin.email === email) ||
    (store.claimedAdmin && store.claimedAdmin.email === email) ||
    store.usersByEmail.has(email)
  ) {
    return {
      error: 'An account with this CGU Mail ID already exists. Please sign in instead.',
      status: 409,
    };
  }

  for (const existing of store.usersByEmail.values()) {
    if (
      existing.role === 'student' &&
      existing.registrationNumber?.toUpperCase() === registrationNumber
    ) {
      return {
        error: 'This University Registration Number is already registered.',
        status: 409,
      };
    }
  }

  const now = Date.now();
  const cloudSync = await firebaseCreateOrSyncAccount({
    email,
    password,
    displayName: name,
    metadata: {
      role: 'student',
      department: 'B.Tech',
      registrationNumber,
      status: 'Active',
      createdAt: now,
    },
    fetchImpl: options?.fetchImpl,
  });

  if (cloudSync.status === 'email_exists_mismatch') {
    return {
      error: 'An account with this CGU Mail ID already exists. Please sign in instead.',
      status: 409,
    };
  }

  const { salt, hash } = hashPassword(password);
  const record: AuthUserRecord = {
    id: cloudSync.uid ? `stu-${cloudSync.uid}` : `stu-${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    role: 'student',
    university: UNIVERSITY_NAME,
    registrationNumber,
    department: 'B.Tech',
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    updatedAt: now,
  };

  store.deletedEmails.delete(email);
  store.usersByEmail.set(email, record);
  persistAuthStore(store);
  const user = toPublicUser(record);
  const token = signSessionToken(user);
  return { user, token };
}

export function authenticateUser(input: {
  email: string;
  password: string;
}): { user?: PublicAuthUser; token?: string; error?: string; status?: number } {
  const email = normalizeEmail(input.email || '');
  const password = input.password || '';

  if (!isValidEmailFormat(email) || !password) {
    return { error: 'Please enter a valid email address and password.', status: 400 };
  }

  const store = getAuthStore();

  // 1. Check server env Admin credentials first (no domain restriction)
  const envAdmin = getEnvAdminCredentials();
  if (envAdmin && envAdmin.email === email) {
    if (!timingSafeCompareStrings(password, envAdmin.password)) {
      return { error: 'Invalid email address or password.', status: 401 };
    }
    const adminUser: PublicAuthUser = {
      id: 'admin-primary',
      name: 'System Administrator',
      email: envAdmin.email,
      role: 'admin',
      university: UNIVERSITY_NAME,
      department: 'Administration',
      status: 'Active',
      createdAt: 0,
    };
    return { user: adminUser, token: signSessionToken(adminUser) };
  }

  // 2. Check claimed single Admin account (no domain restriction)
  if (!envAdmin && store.claimedAdmin && store.claimedAdmin.email === email) {
    if (
      !verifyPassword(
        password,
        store.claimedAdmin.passwordSalt,
        store.claimedAdmin.passwordHash
      )
    ) {
      return { error: 'Invalid email address or password.', status: 401 };
    }
    const adminUser = toPublicUser(store.claimedAdmin);
    return { user: adminUser, token: signSessionToken(adminUser) };
  }

  // 3. Check registered Students and Admin-added Faculties (@cgu-odisha.ac.in)
  const record = store.usersByEmail.get(email);
  if (!record) {
    return { error: 'Invalid email address or password.', status: 401 };
  }
  if (record.status !== 'Active') {
    return {
      error: 'This account has been deactivated by the Administrator.',
      status: 403,
    };
  }
  if (!verifyPassword(password, record.passwordSalt, record.passwordHash)) {
    return { error: 'Invalid email address or password.', status: 401 };
  }

  const user = toPublicUser(record);
  return { user, token: signSessionToken(user) };
}

export async function authenticateUserPersistent(
  input: {
    email: string;
    password: string;
  },
  options?: { fetchImpl?: typeof fetch }
): Promise<{ user?: PublicAuthUser; token?: string; error?: string; status?: number }> {
  const email = normalizeEmail(input.email || '');
  const password = input.password || '';

  if (!isValidEmailFormat(email) || !password) {
    return { error: 'Please enter a valid email address and password.', status: 400 };
  }

  const store = getAuthStore();
  const localResult = authenticateUser({ email, password });
  if (localResult.user && localResult.token) {
    const localRecord = store.usersByEmail.get(email);
    const localIsPlaceholderName =
      localRecord &&
      isNamePlaceholderOrRegNo(
        localRecord.name,
        localResult.user.registrationNumber,
        localRecord.email
      );

    if (localRecord && localIsPlaceholderName) {
      // Check Firebase Auth in case a real full name exists there while local cache stored a regNo/placeholder
      const cloudLookup = await firebaseRecoverAccountOnSignIn({
        email,
        password,
        fetchImpl: options?.fetchImpl,
      }).catch(() => null);
      if (
        cloudLookup &&
        cloudLookup.ok &&
        cloudLookup.displayName &&
        !isNamePlaceholderOrRegNo(
          cloudLookup.displayName,
          localResult.user.registrationNumber,
          email
        )
      ) {
        localRecord.name = cloudLookup.displayName.trim().slice(0, 120);
        if (localResult.user.registrationNumber && !localRecord.registrationNumber) {
          localRecord.registrationNumber = localResult.user.registrationNumber;
        }
        localRecord.updatedAt = Date.now();
        persistAuthStore(store);
        const refreshedUser = toPublicUser(localRecord);
        return { user: refreshedUser, token: signSessionToken(refreshedUser) };
      }
    }

    if (
      (localResult.user.role === 'teacher' || localResult.user.role === 'student') &&
      !isNamePlaceholderOrRegNo(
        localResult.user.name,
        localResult.user.registrationNumber,
        localResult.user.email
      )
    ) {
      void firebaseSyncProfileMetadata({
        email,
        password,
        displayName: localResult.user.name,
        metadata: {
          role: localResult.user.role,
          department: localResult.user.department,
          registrationNumber: localResult.user.registrationNumber,
          status: localResult.user.status,
          createdAt: localResult.user.createdAt,
        },
        fetchImpl: options?.fetchImpl,
      }).catch(() => {});
    }
    return localResult;
  }
  // If local account exists and was explicitly deactivated or failed password verification, return immediately
  if (localResult.status === 403 || store.usersByEmail.has(email) || store.claimedAdmin?.email === email) {
    return localResult;
  }
  if (store.deletedEmails.has(email)) {
    return { error: 'Invalid email address or password.', status: 401 };
  }

  // Account not in ephemeral disk cache (e.g. server restarted or scaled to a fresh instance) ->
  // verify & recover seamlessly from Firebase Auth cloud storage.
  const recovered = await firebaseRecoverAccountOnSignIn({
    email,
    password,
    fetchImpl: options?.fetchImpl,
  });

  if (!recovered.ok) {
    if (recovered.reason === 'disabled') {
      return { error: 'This account has been deactivated by the Administrator.', status: 403 };
    }
    return { error: 'Invalid email address or password.', status: 401 };
  }

  const decoded = decodeFirebaseProfilePhotoUrl(recovered.photoUrl);
  if (decoded?.status === 'Deactivated') {
    return { error: 'This account has been deactivated by the Administrator.', status: 403 };
  }

  const now = Date.now();
  const { salt, hash } = hashPassword(password);

  if (decoded?.role === 'admin') {
    const adminRecord: AuthUserRecord = {
      id: 'admin-primary',
      name: recovered.displayName || 'System Administrator',
      email,
      role: 'admin',
      university: UNIVERSITY_NAME,
      department: 'Administration',
      status: 'Active',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: decoded.createdAt || now,
      updatedAt: now,
    };
    store.claimedAdmin = adminRecord;
    persistAuthStore(store);
    const adminUser = toPublicUser(adminRecord);
    return { user: adminUser, token: signSessionToken(adminUser) };
  }

  const inferredRole: 'teacher' | 'student' =
    decoded?.role === 'teacher'
      ? 'teacher'
      : decoded?.role === 'student'
      ? 'student'
      : /^(Prof\.|Dr\.)\s*/i.test(recovered.displayName || '')
      ? 'teacher'
      : 'student';

  const inferredRegNo =
    decoded?.registrationNumber ||
    (inferredRole === 'student' ? extractRegNoFromStudentEmail(email) || undefined : undefined);

  const rawDisplayName = (recovered.displayName || '').trim();
  const resolvedName =
    rawDisplayName &&
    (!inferredRegNo || !isNamePlaceholderOrRegNo(rawDisplayName, inferredRegNo, email))
      ? rawDisplayName
      : inferredRole === 'teacher'
        ? 'Faculty Member'
        : 'Student';

  const restoredRecord: AuthUserRecord = {
    id:
      recovered.uid
        ? `${inferredRole === 'teacher' ? 'fac' : 'stu'}-${recovered.uid}`
        : `${inferredRole === 'teacher' ? 'fac' : 'stu'}-${crypto.randomBytes(8).toString('hex')}`,
    name: resolvedName,
    email,
    role: inferredRole,
    university: UNIVERSITY_NAME,
    department:
      decoded?.department || (inferredRole === 'teacher' ? 'Computer Science' : 'B.Tech'),
    registrationNumber: inferredRegNo,
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: decoded?.createdAt || now,
    updatedAt: now,
  };

  store.usersByEmail.set(email, restoredRecord);
  persistAuthStore(store);

  const user = toPublicUser(restoredRecord);
  return { user, token: signSessionToken(user) };
}

export function createFacultyAccountByAdmin(input: {
  name: string;
  email: string;
  password: string;
  department?: string;
}): { user?: PublicAuthUser; error?: string; status?: number } {
  const store = getAuthStore();
  const name = (input.name || '').trim().slice(0, 120);
  const email = normalizeEmail(input.email || '');
  const password = input.password || '';
  const department = (input.department || 'Computer Science').trim().slice(0, 120) || 'Computer Science';

  if (name.length < 2) {
    return { error: 'Please enter the faculty member’s full name.', status: 400 };
  }
  if (!isValidCguEmail(email)) {
    return {
      error: `Faculty CGU Mail ID must end with ${CGU_EMAIL_DOMAIN}.`,
      status: 400,
    };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'Assigned password must be between 8 and 128 characters.', status: 400 };
  }

  const envAdmin = getEnvAdminCredentials();
  if (
    (envAdmin && envAdmin.email === email) ||
    (store.claimedAdmin && store.claimedAdmin.email === email) ||
    store.usersByEmail.has(email)
  ) {
    return { error: 'An account with this CGU Mail ID already exists.', status: 409 };
  }

  const now = Date.now();
  const { salt, hash } = hashPassword(password);
  const record: AuthUserRecord = {
    id: `fac-${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    role: 'teacher',
    university: UNIVERSITY_NAME,
    department,
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    updatedAt: now,
  };

  store.deletedEmails.delete(email);
  store.usersByEmail.set(email, record);
  persistAuthStore(store);
  return { user: toPublicUser(record) };
}

export async function createFacultyAccountByAdminPersistent(
  input: {
    name: string;
    email: string;
    password: string;
    department?: string;
  },
  options?: { fetchImpl?: typeof fetch }
): Promise<{ user?: PublicAuthUser; error?: string; status?: number }> {
  const store = getAuthStore();
  const name = (input.name || '').trim().slice(0, 120);
  const email = normalizeEmail(input.email || '');
  const password = input.password || '';
  const department = (input.department || 'Computer Science').trim().slice(0, 120) || 'Computer Science';

  if (name.length < 2) {
    return { error: 'Please enter the faculty member’s full name.', status: 400 };
  }
  if (!isValidCguEmail(email)) {
    return {
      error: `Faculty CGU Mail ID must end with ${CGU_EMAIL_DOMAIN}.`,
      status: 400,
    };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: 'Assigned password must be between 8 and 128 characters.', status: 400 };
  }

  const envAdmin = getEnvAdminCredentials();
  const existingRecord = store.usersByEmail.get(email);
  if (
    (envAdmin && envAdmin.email === email) ||
    (store.claimedAdmin && store.claimedAdmin.email === email) ||
    existingRecord?.role === 'teacher'
  ) {
    return { error: 'An account with this CGU Mail ID already exists.', status: 409 };
  }

  const now = Date.now();
  const cloudSync = await firebaseCreateOrSyncAccount({
    email,
    password,
    displayName: name,
    metadata: {
      role: 'teacher',
      department,
      status: 'Active',
      createdAt: existingRecord?.createdAt || now,
    },
    fetchImpl: options?.fetchImpl,
  });

  if (cloudSync.status === 'email_exists_mismatch' && !existingRecord) {
    return {
      error:
        'An account with this CGU Mail ID already exists in authentication storage. Ask the faculty member to sign in, or switch their role to Faculty from the Directory.',
      status: 409,
    };
  }

  const { salt, hash } = hashPassword(password);
  const record: AuthUserRecord = {
    id: cloudSync.uid
      ? `fac-${cloudSync.uid}`
      : existingRecord
      ? existingRecord.id.replace(/^stu-/, 'fac-')
      : `fac-${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    role: 'teacher',
    university: UNIVERSITY_NAME,
    department,
    status: 'Active',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: existingRecord?.createdAt || now,
    updatedAt: now,
  };

  store.deletedEmails.delete(email);
  store.usersByEmail.set(email, record);
  persistAuthStore(store);
  return { user: toPublicUser(record) };
}

export function updateManagedUserByAdmin(input: {
  userId: string;
  action: 'toggle_status' | 'reset_password' | 'delete_user' | 'set_role';
  newPassword?: string;
  role?: 'teacher' | 'student';
  department?: string;
}): { user?: PublicAuthUser; deletedUserId?: string; error?: string; status?: number } {
  const store = getAuthStore();
  let target: AuthUserRecord | undefined;
  let targetEmail: string | undefined;
  for (const [emailKey, record] of store.usersByEmail.entries()) {
    if (record.id === input.userId) {
      target = record;
      targetEmail = emailKey;
      break;
    }
  }
  if (!target || !targetEmail) {
    return { error: 'User account not found.', status: 404 };
  }

  if (input.action === 'delete_user') {
    store.usersByEmail.delete(targetEmail);
    store.deletedEmails.add(targetEmail);
    persistAuthStore(store);
    return { deletedUserId: target.id };
  }

  if (input.action === 'toggle_status') {
    target.status = target.status === 'Active' ? 'Deactivated' : 'Active';
    target.updatedAt = Date.now();
    persistAuthStore(store);
    return { user: toPublicUser(target) };
  }

  if (input.action === 'set_role') {
    if (input.role !== 'teacher' && input.role !== 'student') {
      return { error: 'Valid role (teacher or student) is required.', status: 400 };
    }
    target.role = input.role;
    if (input.role === 'teacher') {
      target.id = target.id.replace(/^stu-/, 'fac-');
      target.registrationNumber = undefined;
      const cleanDept = input.department?.trim().slice(0, 120);
      target.department =
        cleanDept ||
        (target.department && target.department !== 'B.Tech'
          ? target.department
          : 'Computer Science & Engineering');
    } else {
      target.id = target.id.replace(/^fac-/, 'stu-');
      target.department = input.department?.trim().slice(0, 120) || 'B.Tech';
    }
    target.updatedAt = Date.now();
    persistAuthStore(store);
    return { user: toPublicUser(target) };
  }

  if (input.action === 'reset_password') {
    const nextPassword = input.newPassword || '';
    if (nextPassword.length < 8 || nextPassword.length > 128) {
      return { error: 'New password must be between 8 and 128 characters.', status: 400 };
    }
    const { salt, hash } = hashPassword(nextPassword);
    target.passwordSalt = salt;
    target.passwordHash = hash;
    target.updatedAt = Date.now();
    persistAuthStore(store);
    return { user: toPublicUser(target) };
  }

  return { error: 'Unsupported action.', status: 400 };
}

export function syncCachedFacultyRolesByAdmin(
  entries: Array<{ email?: string; name?: string; department?: string; role?: AuthRole }>
): PublicAuthUser[] {
  const store = getAuthStore();
  let changed = false;

  for (const entry of entries) {
    if (entry.role !== 'teacher' || typeof entry.email !== 'string') continue;
    const email = normalizeEmail(entry.email);
    const existing = store.usersByEmail.get(email);
    if (!existing) continue;
    if (existing.role !== 'teacher' && !existing.registrationNumber) {
      existing.role = 'teacher';
      existing.id = existing.id.replace(/^stu-/, 'fac-');
      if (entry.name && (!existing.name || existing.name === email.split('@')[0])) {
        existing.name = entry.name.trim().slice(0, 120);
      }
      existing.department =
        entry.department?.trim().slice(0, 120) ||
        (existing.department && existing.department !== 'B.Tech'
          ? existing.department
          : 'Computer Science & Engineering');
      existing.updatedAt = Date.now();
      changed = true;
    }
  }

  if (changed) {
    persistAuthStore(store);
  }
  return listAllManagedUsers();
}

export function changeAuthenticatedPassword(input: {
  actor: PublicAuthUser;
  currentPassword: string;
  newPassword: string;
}): { ok?: boolean; error?: string; status?: number } {
  const { actor, currentPassword, newPassword } = input;
  if (!currentPassword || !newPassword) {
    return { error: 'Current password and new password are required.', status: 400 };
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return { error: 'New password must be between 8 and 128 characters.', status: 400 };
  }

  const store = getAuthStore();

  if (actor.role === 'admin') {
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin) {
      return {
        error:
          'Admin password is managed by server environment secrets (ADMIN_PASSWORD). Update it in Settings -> Secrets.',
        status: 400,
      };
    }
    if (!store.claimedAdmin || store.claimedAdmin.email !== actor.email) {
      return { error: 'Administrator account not found.', status: 404 };
    }
    if (
      !verifyPassword(
        currentPassword,
        store.claimedAdmin.passwordSalt,
        store.claimedAdmin.passwordHash
      )
    ) {
      return { error: 'Current password is incorrect.', status: 401 };
    }
    const { salt, hash } = hashPassword(newPassword);
    store.claimedAdmin.passwordSalt = salt;
    store.claimedAdmin.passwordHash = hash;
    store.claimedAdmin.updatedAt = Date.now();
    persistAuthStore(store);
    return { ok: true };
  }

  const record = store.usersByEmail.get(normalizeEmail(actor.email));
  if (!record) {
    return { error: 'Account not found.', status: 404 };
  }
  if (!verifyPassword(currentPassword, record.passwordSalt, record.passwordHash)) {
    return { error: 'Current password is incorrect.', status: 401 };
  }
  const { salt, hash } = hashPassword(newPassword);
  record.passwordSalt = salt;
  record.passwordHash = hash;
  record.updatedAt = Date.now();
  persistAuthStore(store);
  return { ok: true };
}

export async function changeAuthenticatedPasswordPersistent(
  input: {
    actor: PublicAuthUser;
    currentPassword: string;
    newPassword: string;
  },
  options?: { fetchImpl?: typeof fetch }
): Promise<{ ok?: boolean; error?: string; status?: number }> {
  const local = changeAuthenticatedPassword(input);
  if (local.error) return local;

  await firebaseUpdateAccountPassword({
    email: input.actor.email,
    currentPassword: input.currentPassword,
    newPassword: input.newPassword,
    fetchImpl: options?.fetchImpl,
  }).catch(() => {});

  return local;
}

export function updateAuthenticatedUserProfile(input: {
  actor: PublicAuthUser;
  name?: string;
  registrationNumber?: string;
  department?: string;
}): { user?: PublicAuthUser; token?: string; error?: string; status?: number } {
  const { actor } = input;
  const store = getAuthStore();
  const normalizedEmail = normalizeEmail(actor.email);

  if (actor.role === 'admin') {
    const cleanName = input.name?.trim().slice(0, 120);
    if (cleanName && cleanName.length < 2) {
      return { error: 'Full name must be at least 2 characters.', status: 400 };
    }
    if (store.claimedAdmin && store.claimedAdmin.email === normalizedEmail) {
      if (cleanName) store.claimedAdmin.name = cleanName;
      store.claimedAdmin.updatedAt = Date.now();
      persistAuthStore(store);
      const user = toPublicUser(store.claimedAdmin);
      return { user, token: signSessionToken(user) };
    }
    const updatedAdmin: PublicAuthUser = {
      ...actor,
      name: cleanName || actor.name,
    };
    return { user: updatedAdmin, token: signSessionToken(updatedAdmin) };
  }

  let record = store.usersByEmail.get(normalizedEmail);
  if (!record) {
    // Recreate local persistent record from verified session token if disk store was missing it
    const now = Date.now();
    const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
    record = {
      id: actor.id,
      name: actor.name,
      email: normalizedEmail,
      role: actor.role,
      university: UNIVERSITY_NAME,
      registrationNumber: actor.registrationNumber,
      department: actor.department,
      status: 'Active',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: actor.createdAt || now,
      updatedAt: now,
    };
    store.usersByEmail.set(normalizedEmail, record);
  }

  if (typeof input.name === 'string') {
    const cleanName = input.name.trim().slice(0, 120);
    if (cleanName.length < 2) {
      return { error: 'Please enter a valid full name (at least 2 characters).', status: 400 };
    }
    record.name = cleanName;
  }

  if (typeof input.department === 'string' && input.department.trim()) {
    record.department = input.department.trim().slice(0, 120);
  }

  if (actor.role === 'student' && typeof input.registrationNumber === 'string') {
    const cleanReg = input.registrationNumber.trim().toUpperCase().slice(0, 64);
    if (cleanReg.length > 0) {
      if (cleanReg.length < 3) {
        return {
          error: 'University Registration Number must be at least 3 characters.',
          status: 400,
        };
      }
      for (const other of store.usersByEmail.values()) {
        if (
          other.email !== normalizedEmail &&
          other.role === 'student' &&
          other.registrationNumber?.toUpperCase() === cleanReg
        ) {
          return {
            error: 'This University Registration Number is already linked to another student.',
            status: 409,
          };
        }
      }
      record.registrationNumber = cleanReg;
    }
  }

  record.updatedAt = Date.now();
  persistAuthStore(store);

  const user = toPublicUser(record);
  return { user, token: signSessionToken(user) };
}

export function findStudentIdentityFromAccount(input: {
  studentId?: string;
  rollNo?: string;
}): { name?: string; registrationNumber?: string } | null {
  const store = getAuthStore();
  const cleanId = input.studentId?.trim() ?? '';
  const cleanRoll = input.rollNo?.trim().toUpperCase() ?? '';
  if (!cleanId && !cleanRoll) return null;

  for (const record of store.usersByEmail.values()) {
    if (record.role !== 'student') continue;
    const regNo =
      record.registrationNumber?.trim() ||
      extractRegNoFromStudentEmail(record.email) ||
      undefined;
    const matchesId = cleanId && record.id === cleanId;
    const matchesRoll = cleanRoll && regNo && regNo.toUpperCase() === cleanRoll;
    if (!matchesId && !matchesRoll) continue;

    const realName = !isNamePlaceholderOrRegNo(record.name, regNo, record.email)
      ? record.name.trim()
      : undefined;
    return {
      name: realName,
      registrationNumber: regNo,
    };
  }
  return null;
}

export function listAllManagedUsers(): PublicAuthUser[] {
  const store = getAuthStore();
  const list: PublicAuthUser[] = [];
  for (const record of store.usersByEmail.values()) {
    list.push(toPublicUser(record));
  }
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

// ============================================================================
// Unified Firebase Firestore Account Synchronization Layer
// ============================================================================

const FS_MANAGED_ACCOUNTS_COLLECTION = 'managedAccounts';
const FS_PLATFORM_STATE_COLLECTION = 'platformState';
const FS_CLAIMED_ADMIN_DOC_ID = 'claimed-admin';

interface FirestoreManagedAccountDoc extends Partial<AuthUserRecord> {
  deleted?: boolean;
  deletedAt?: number;
}

function getManagedAccountDocId(emailInput: string): string {
  return sanitizeFirestoreDocId(normalizeEmail(emailInput));
}

function isValidAuthUserRecord(raw: unknown): raw is AuthUserRecord {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Partial<AuthUserRecord>;
  return Boolean(
    rec.id &&
      rec.email &&
      rec.passwordHash &&
      rec.passwordSalt &&
      (rec.role === 'student' || rec.role === 'teacher' || rec.role === 'admin')
  );
}

function stripDeletedFlags(doc: FirestoreManagedAccountDoc): AuthUserRecord | null {
  if (!isValidAuthUserRecord(doc)) return null;
  const clean: AuthUserRecord = {
    id: doc.id,
    name: doc.name,
    email: doc.email,
    role: doc.role,
    university: doc.university,
    registrationNumber: doc.registrationNumber,
    department: doc.department,
    status: doc.status === 'Deactivated' ? 'Deactivated' : 'Active',
    passwordSalt: doc.passwordSalt,
    passwordHash: doc.passwordHash,
    createdAt: typeof doc.createdAt === 'number' ? doc.createdAt : Date.now(),
    updatedAt: typeof doc.updatedAt === 'number' ? doc.updatedAt : Date.now(),
  };
  return clean;
}

export async function kvHydrateAuthUserByEmailAsync(emailInput: string): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const email = normalizeEmail(emailInput);
  if (!email) return;
  const store = getAuthStore();
  const docId = getManagedAccountDocId(email);
  if (!docId) return;

  const [userRes, adminRes] = await Promise.all([
    fsGetDoc<FirestoreManagedAccountDoc>(FS_MANAGED_ACCOUNTS_COLLECTION, docId),
    fsGetDoc<AuthUserRecord>(FS_PLATFORM_STATE_COLLECTION, FS_CLAIMED_ADMIN_DOC_ID),
  ]);

  if (userRes.ok) {
    if (userRes.exists && userRes.data?.deleted) {
      store.usersByEmail.delete(email);
      store.deletedEmails.add(email);
    } else if (userRes.exists && userRes.data) {
      const rec = stripDeletedFlags(userRes.data);
      if (rec) {
        store.deletedEmails.delete(email);
        store.usersByEmail.set(normalizeEmail(rec.email), rec);
      }
    }
  }

  if (adminRes.ok && adminRes.exists && isValidAuthUserRecord(adminRes.data)) {
    store.claimedAdmin = adminRes.data;
  }

  persistAuthStore(store);
}

export async function kvHydrateAllAuthUsersAsync(): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const store = getAuthStore();
  const [usersListRes, adminRes] = await Promise.all([
    fsListCollection<FirestoreManagedAccountDoc>(FS_MANAGED_ACCOUNTS_COLLECTION, {
      pageSize: 300,
    }),
    fsGetDoc<AuthUserRecord>(FS_PLATFORM_STATE_COLLECTION, FS_CLAIMED_ADMIN_DOC_ID),
  ]);

  if (usersListRes.ok) {
    for (const entry of usersListRes.docs) {
      const data = entry.data;
      if (!data) continue;
      const cleanEmail = normalizeEmail(
        typeof data.email === 'string' && data.email.trim() ? data.email : entry.id
      );
      if (!cleanEmail) continue;
      if (data.deleted) {
        store.deletedEmails.add(cleanEmail);
        store.usersByEmail.delete(cleanEmail);
        continue;
      }
      const rec = stripDeletedFlags(data);
      if (rec) {
        store.deletedEmails.delete(normalizeEmail(rec.email));
        store.usersByEmail.set(normalizeEmail(rec.email), rec);
      }
    }
  }

  if (adminRes.ok && adminRes.exists && isValidAuthUserRecord(adminRes.data)) {
    store.claimedAdmin = adminRes.data;
  }

  persistAuthStore(store);
}

export async function kvSyncUserRecordByEmailAsync(emailInput: string): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const store = getAuthStore();
  const email = normalizeEmail(emailInput);
  const rec = store.usersByEmail.get(email);
  const docId = getManagedAccountDocId(email);
  if (rec && docId) {
    await fsSetDoc(FS_MANAGED_ACCOUNTS_COLLECTION, docId, {
      ...rec,
      deleted: false,
    });
  }
}

export async function kvSyncUserRecordByIdAsync(userId: string): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const store = getAuthStore();
  for (const [email, rec] of store.usersByEmail.entries()) {
    if (rec.id === userId) {
      const docId = getManagedAccountDocId(email);
      if (docId) {
        await fsSetDoc(FS_MANAGED_ACCOUNTS_COLLECTION, docId, {
          ...rec,
          deleted: false,
        });
      }
      return;
    }
  }
}

export async function kvMarkDeletedUserByEmailAsync(emailInput: string): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const email = normalizeEmail(emailInput);
  const docId = getManagedAccountDocId(email);
  if (!docId) return;
  // Keep a lightweight tombstone inside managedAccounts so deleted users cannot resurrect on another instance.
  await fsSetDoc(FS_MANAGED_ACCOUNTS_COLLECTION, docId, {
    email,
    deleted: true,
    deletedAt: Date.now(),
  });
}

export async function kvSyncClaimedAdminAsync(): Promise<void> {
  if (!isFirestoreBackendConfigured()) return;
  const store = getAuthStore();
  if (store.claimedAdmin) {
    await fsSetDoc(
      FS_PLATFORM_STATE_COLLECTION,
      FS_CLAIMED_ADMIN_DOC_ID,
      store.claimedAdmin as unknown as Record<string, unknown>
    );
  }
}

export async function authenticateUserPersistentKv(
  input: { email: string; password: string },
  options?: { fetchImpl?: typeof fetch }
) {
  await kvHydrateAuthUserByEmailAsync(input.email);
  const res = await authenticateUserPersistent(input, options);
  if (res.user && res.user.role !== 'admin') {
    await kvSyncUserRecordByEmailAsync(res.user.email);
  } else if (res.user?.role === 'admin') {
    await kvSyncClaimedAdminAsync();
  }
  return res;
}

export async function registerStudentAccountPersistentKv(
  input: {
    name: string;
    email: string;
    registrationNumber: string;
    password: string;
  },
  options?: { fetchImpl?: typeof fetch }
) {
  await kvHydrateAllAuthUsersAsync();
  const res = await registerStudentAccountPersistent(input, options);
  if (res.user) {
    await kvSyncUserRecordByEmailAsync(res.user.email);
  }
  return res;
}

export async function createFacultyAccountByAdminPersistentKv(
  input: {
    name: string;
    email: string;
    password: string;
    department?: string;
  },
  options?: { fetchImpl?: typeof fetch }
) {
  await kvHydrateAllAuthUsersAsync();
  const res = await createFacultyAccountByAdminPersistent(input, options);
  if (res.user) {
    await kvSyncUserRecordByEmailAsync(res.user.email);
  }
  return res;
}

export async function updateManagedUserByAdminAsync(input: {
  userId: string;
  action: 'toggle_status' | 'reset_password' | 'delete_user' | 'set_role';
  newPassword?: string;
  role?: 'teacher' | 'student';
  department?: string;
}) {
  await kvHydrateAllAuthUsersAsync();
  const store = getAuthStore();
  let targetEmail: string | undefined;
  for (const [emailKey, rec] of store.usersByEmail.entries()) {
    if (rec.id === input.userId) {
      targetEmail = emailKey;
      break;
    }
  }
  const res = updateManagedUserByAdmin(input);
  if (!res.error) {
    if (res.deletedUserId && targetEmail) {
      await kvMarkDeletedUserByEmailAsync(targetEmail);
    } else if (res.user) {
      await kvSyncUserRecordByEmailAsync(res.user.email);
    }
  }
  return res;
}

export async function listAllManagedUsersAsync(): Promise<PublicAuthUser[]> {
  await kvHydrateAllAuthUsersAsync();
  return listAllManagedUsers();
}

export async function syncCachedFacultyRolesByAdminAsync(
  entries: Array<{ email?: string; name?: string; department?: string; role?: AuthRole }>
): Promise<PublicAuthUser[]> {
  await kvHydrateAllAuthUsersAsync();
  const users = syncCachedFacultyRolesByAdmin(entries);
  if (isFirestoreBackendConfigured()) {
    const store = getAuthStore();
    const ops: FirestoreBatchWriteOp[] = [];
    for (const entry of entries) {
      if (!entry.email) continue;
      const email = normalizeEmail(entry.email);
      const rec = store.usersByEmail.get(email);
      const docId = getManagedAccountDocId(email);
      if (rec && docId) {
        ops.push({
          type: 'set',
          collection: FS_MANAGED_ACCOUNTS_COLLECTION,
          docId,
          data: {
            ...rec,
            deleted: false,
          },
        });
      }
    }
    if (ops.length > 0) {
      await fsBatchWrite(ops);
    }
  }
  return users;
}

export async function updateAuthenticatedUserProfileAsync(input: {
  actor: PublicAuthUser;
  name?: string;
  registrationNumber?: string;
  department?: string;
}) {
  await kvHydrateAuthUserByEmailAsync(input.actor.email);
  const res = updateAuthenticatedUserProfile(input);
  if (res.user) {
    if (res.user.role === 'admin') {
      await kvSyncClaimedAdminAsync();
    } else {
      await kvSyncUserRecordByEmailAsync(res.user.email);
    }
  }
  return res;
}

export async function changeAuthenticatedPasswordPersistentAsync(
  input: {
    actor: PublicAuthUser;
    currentPassword: string;
    newPassword: string;
  },
  options?: { fetchImpl?: typeof fetch }
) {
  await kvHydrateAuthUserByEmailAsync(input.actor.email);
  const res = await changeAuthenticatedPasswordPersistent(input, options);
  if (!res.error) {
    if (input.actor.role === 'admin') {
      await kvSyncClaimedAdminAsync();
    } else {
      await kvSyncUserRecordByEmailAsync(input.actor.email);
    }
  }
  return res;
}

export async function claimInitialAdminPersistentAsync(
  input: { email: string; password: string; name?: string },
  options?: { fetchImpl?: typeof fetch }
) {
  await kvHydrateAllAuthUsersAsync();
  const res = await claimInitialAdminPersistent(input, options);
  if (res.user) {
    await kvSyncClaimedAdminAsync();
  }
  return res;
}

export async function getAdminSetupStatusAsync() {
  if (isFirestoreBackendConfigured()) {
    const adminRes = await fsGetDoc<AuthUserRecord>(
      FS_PLATFORM_STATE_COLLECTION,
      FS_CLAIMED_ADMIN_DOC_ID
    );
    if (adminRes.ok && adminRes.exists && isValidAuthUserRecord(adminRes.data)) {
      const store = getAuthStore();
      store.claimedAdmin = adminRes.data;
    }
  }
  return getAdminSetupStatus();
}

