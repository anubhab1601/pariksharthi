import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const CGU_EMAIL_DOMAIN = '@cgu-odisha.ac.in';
export const UNIVERSITY_NAME = 'C. V. Raman Global University';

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
  iat: number;
  exp: number;
}

interface AuthStore {
  usersByEmail: Map<string, AuthUserRecord>;
  claimedAdmin: AuthUserRecord | null;
  sessionSecret: string;
  loadedMtimeMs: number;
}

interface PersistedAuthData {
  users: AuthUserRecord[];
  claimedAdmin: AuthUserRecord | null;
}

declare global {
  var __pariksharthiAuthStore: AuthStore | undefined;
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
  const resolved = path.resolve(baseDir, 'pariksharthi-cgu-auth-store.json');
  if (!resolved.startsWith(baseDir + path.sep)) {
    return path.join(baseDir, 'pariksharthi-cgu-auth-store.json');
  }
  return resolved;
}

function persistAuthStore(store: AuthStore): void {
  try {
    const filePath = getAuthStoreFilePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload: PersistedAuthData = {
      users: Array.from(store.usersByEmail.values()),
      claimedAdmin: store.claimedAdmin,
    };
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    const stat = fs.statSync(filePath);
    store.loadedMtimeMs = stat.mtimeMs;
  } catch {
    // Keep in-memory store operational even if filesystem is read-only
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
  return true;
}

function syncAuthStoreFromDisk(store: AuthStore): void {
  try {
    const filePath = getAuthStoreFilePath();
    if (!fs.existsSync(filePath)) {
      // One-time migration from legacy /tmp file if it still exists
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
      sessionSecret:
        process.env.AUTH_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex'),
      loadedMtimeMs: -1,
    };
    syncAuthStoreFromDisk(initial);
    globalThis.__pariksharthiAuthStore = initial;
  } else {
    syncAuthStoreFromDisk(globalThis.__pariksharthiAuthStore);
  }
  return globalThis.__pariksharthiAuthStore;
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
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
    university: record.university,
    registrationNumber: record.registrationNumber,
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

export function signSessionToken(user: Pick<PublicAuthUser, 'id' | 'email' | 'role'>): string {
  const store = getAuthStore();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AuthSessionPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    iat: nowSec,
    exp: nowSec + 60 * 60 * 12, // 12 hours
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

    if (parsed.role === 'admin') {
      const envAdmin = getEnvAdminCredentials();
      if (envAdmin && envAdmin.email === parsed.email) {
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
      if (store.claimedAdmin && store.claimedAdmin.email === parsed.email) {
        return toPublicUser(store.claimedAdmin);
      }
      return null;
    }

    const record = store.usersByEmail.get(normalizeEmail(parsed.email));
    if (!record || record.status !== 'Active') return null;
    return toPublicUser(record);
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
  persistAuthStore(store);
  const user = toPublicUser(record);
  const token = signSessionToken(user);
  return { user, token };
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

  store.usersByEmail.set(email, record);
  persistAuthStore(store);
  return { user: toPublicUser(record) };
}

export function updateManagedUserByAdmin(input: {
  userId: string;
  action: 'toggle_status' | 'reset_password' | 'delete_user';
  newPassword?: string;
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
    persistAuthStore(store);
    return { deletedUserId: target.id };
  }

  if (input.action === 'toggle_status') {
    target.status = target.status === 'Active' ? 'Deactivated' : 'Active';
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

export function listAllManagedUsers(): PublicAuthUser[] {
  const store = getAuthStore();
  const list: PublicAuthUser[] = [];
  for (const record of store.usersByEmail.values()) {
    list.push(toPublicUser(record));
  }
  return list.sort((a, b) => b.createdAt - a.createdAt);
}
