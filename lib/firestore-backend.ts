import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

const DEFAULT_FIREBASE_PROJECT_ID = 'pariksharthi';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DATASTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

interface ServiceAccountCreds {
  clientEmail: string;
  privateKey: string;
  projectId: string;
  tokenUri: string;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
  clientEmail: string;
}

interface FirestoreRequestContext {
  idToken?: string;
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

declare global {
  var __pariksharthiFirestoreTokenCache: CachedAccessToken | undefined;
  var __pariksharthiFirestoreAls: AsyncLocalStorage<FirestoreRequestContext> | undefined;
}

function getAls(): AsyncLocalStorage<FirestoreRequestContext> {
  if (!globalThis.__pariksharthiFirestoreAls) {
    globalThis.__pariksharthiFirestoreAls = new AsyncLocalStorage<FirestoreRequestContext>();
  }
  return globalThis.__pariksharthiFirestoreAls;
}

export function runWithFirestoreIdToken<T>(
  idToken: string | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (!idToken) return fn();
  return getAls().run({ idToken }, fn);
}

function parseServiceAccount(): ServiceAccountCreds | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<{
      client_email: string;
      private_key: string;
      project_id: string;
      token_uri: string;
    }>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      clientEmail: parsed.client_email,
      privateKey: parsed.private_key.replace(/\\n/g, '\n'),
      projectId: parsed.project_id?.trim() || getFirestoreProjectId(),
      tokenUri: parsed.token_uri?.trim() || GOOGLE_OAUTH_TOKEN_URL,
    };
  } catch {
    return null;
  }
}

export function getFirestoreProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_FIREBASE_PROJECT_ID
  );
}

export function getFirestoreDatabaseId(): string {
  return process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
}

function getFirestoreBaseUrl(): string {
  const override = process.env.FIRESTORE_REST_URL?.trim();
  if (override) {
    return override.replace(/\/+$/, '');
  }
  const projectId = encodeURIComponent(getFirestoreProjectId());
  const databaseId = encodeURIComponent(getFirestoreDatabaseId());
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;
}

function getFirestoreDocumentPath(collection: string, docId: string): string {
  const override = process.env.FIRESTORE_REST_URL?.trim();
  if (override) {
    const cleanOverride = override.replace(/\/+$/, '');
    const marker = '/projects/';
    const idx = cleanOverride.indexOf(marker);
    if (idx >= 0) {
      return `${cleanOverride.slice(idx + 1)}/${collection}/${docId}`;
    }
  }
  return `projects/${getFirestoreProjectId()}/databases/${getFirestoreDatabaseId()}/documents/${collection}/${docId}`;
}

export function isFirestoreBackendConfigured(): boolean {
  if (process.env.DISABLE_FIRESTORE_SYNC === '1') return false;
  if (process.env.FIRESTORE_REST_URL?.trim()) return true;
  if (parseServiceAccount()) return true;
  if (getAls().getStore()?.idToken) return true;
  return false;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getServiceAccountAccessToken(sa: ServiceAccountCreds): Promise<string | null> {
  const cached = globalThis.__pariksharthiFirestoreTokenCache;
  const now = Date.now();
  if (
    cached &&
    cached.clientEmail === sa.clientEmail &&
    cached.expiresAtMs > now + 60_000
  ) {
    return cached.token;
  }

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64UrlEncode(
      JSON.stringify({
        iss: sa.clientEmail,
        scope: DATASTORE_SCOPE,
        aud: sa.tokenUri,
        iat,
        exp,
      })
    );
    const unsigned = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = base64UrlEncode(signer.sign(sa.privateKey));
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch(sa.tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      cache: 'no-store',
    });

    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    const ttlMs = Math.max(60, Number(json.expires_in) || 3600) * 1000;
    globalThis.__pariksharthiFirestoreTokenCache = {
      token: json.access_token,
      expiresAtMs: now + ttlMs,
      clientEmail: sa.clientEmail,
    };
    return json.access_token;
  } catch {
    return null;
  }
}

async function resolveAuthHeaders(): Promise<Record<string, string> | null> {
  if (process.env.DISABLE_FIRESTORE_SYNC === '1') return null;
  const reqIdToken = getAls().getStore()?.idToken?.trim();
  const sa = parseServiceAccount();

  if (sa) {
    const token = await getServiceAccountAccessToken(sa);
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  if (reqIdToken) {
    return {
      Authorization: `Bearer ${reqIdToken}`,
      'Content-Type': 'application/json',
    };
  }

  if (process.env.FIRESTORE_REST_URL?.trim()) {
    const mockToken = process.env.FIRESTORE_REST_TOKEN?.trim();
    return {
      ...(mockToken ? { Authorization: `Bearer ${mockToken}` } : {}),
      'Content-Type': 'application/json',
    };
  }

  return null;
}

export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { nullValue: null };
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}

export function encodeFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = encodeFirestoreValue(v);
  }
  return fields;
}

export function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) {
    const n = Number(value.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('stringValue' in value) return value.stringValue;
  if ('arrayValue' in value) {
    const vals = value.arrayValue?.values ?? [];
    return vals.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in value) {
    return decodeFirestoreFields(value.mapValue?.fields);
  }
  return null;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function extractDocId(name: string | undefined): string {
  if (!name) return '';
  const parts = name.split('/');
  return decodeURIComponent(parts[parts.length - 1] || '');
}

export function sanitizeFirestoreDocId(rawId: string): string {
  return rawId.trim().replace(/[^a-zA-Z0-9_\-@.]/g, '_').slice(0, 128);
}

export async function fsGetDoc<T>(
  collection: string,
  docId: string
): Promise<{ ok: boolean; exists: boolean; data: T | null }> {
  const headers = await resolveAuthHeaders();
  if (!headers || !docId) {
    return { ok: false, exists: false, data: null };
  }
  const safeId = encodeURIComponent(docId);
  try {
    const res = await fetch(`${getFirestoreBaseUrl()}/${encodeURIComponent(collection)}/${safeId}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (res.status === 404) {
      return { ok: true, exists: false, data: null };
    }
    if (!res.ok) {
      return { ok: false, exists: false, data: null };
    }
    const doc = (await res.json()) as FirestoreDocument;
    if (!doc?.fields) {
      return { ok: true, exists: false, data: null };
    }
    return { ok: true, exists: true, data: decodeFirestoreFields(doc.fields) as T };
  } catch {
    return { ok: false, exists: false, data: null };
  }
}

export async function fsSetDoc(
  collection: string,
  docId: string,
  data: Record<string, unknown>
): Promise<boolean> {
  const headers = await resolveAuthHeaders();
  if (!headers || !docId) return false;
  const safeId = encodeURIComponent(docId);
  try {
    const res = await fetch(`${getFirestoreBaseUrl()}/${encodeURIComponent(collection)}/${safeId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fsDeleteDoc(collection: string, docId: string): Promise<boolean> {
  const headers = await resolveAuthHeaders();
  if (!headers || !docId) return false;
  const safeId = encodeURIComponent(docId);
  try {
    const res = await fetch(`${getFirestoreBaseUrl()}/${encodeURIComponent(collection)}/${safeId}`, {
      method: 'DELETE',
      headers,
      cache: 'no-store',
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export async function fsListCollection<T>(
  collection: string,
  options?: { pageSize?: number }
): Promise<{ ok: boolean; docs: Array<{ id: string; data: T }> }> {
  const headers = await resolveAuthHeaders();
  if (!headers) return { ok: false, docs: [] };
  const pageSize = Math.min(300, Math.max(1, options?.pageSize ?? 200));
  const out: Array<{ id: string; data: T }> = [];
  let pageToken = '';

  try {
    for (let page = 0; page < 5; page++) {
      const qs = new URLSearchParams({ pageSize: String(pageSize) });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(
        `${getFirestoreBaseUrl()}/${encodeURIComponent(collection)}?${qs.toString()}`,
        {
          method: 'GET',
          headers,
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        return { ok: false, docs: [] };
      }
      const json = (await res.json()) as {
        documents?: FirestoreDocument[];
        nextPageToken?: string;
      };
      const docs = Array.isArray(json.documents) ? json.documents : [];
      for (const doc of docs) {
        const id = extractDocId(doc.name);
        if (!id || !doc.fields) continue;
        out.push({ id, data: decodeFirestoreFields(doc.fields) as T });
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }
    return { ok: true, docs: out };
  } catch {
    return { ok: false, docs: [] };
  }
}

export async function fsBatchGetDocs<T>(
  collection: string,
  docIds: string[]
): Promise<{ ok: boolean; docs: Map<string, T>; missingIds: string[] }> {
  const uniqueIds = Array.from(new Set(docIds.filter(Boolean)));
  const docs = new Map<string, T>();
  const missingIds: string[] = [];
  if (uniqueIds.length === 0) {
    return { ok: true, docs, missingIds };
  }
  const headers = await resolveAuthHeaders();
  if (!headers) return { ok: false, docs, missingIds };

  const baseUrl = getFirestoreBaseUrl();
  const batchGetUrl = `${baseUrl}:batchGet`;

  try {
    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      const docPaths = chunk.map((id) => getFirestoreDocumentPath(collection, id));
      const res = await fetch(batchGetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ documents: docPaths }),
        cache: 'no-store',
      });
      if (!res.ok) {
        return { ok: false, docs, missingIds };
      }
      const entries = (await res.json()) as Array<{
        found?: FirestoreDocument;
        missing?: string;
      }>;
      if (!Array.isArray(entries)) {
        return { ok: false, docs, missingIds };
      }
      for (const entry of entries) {
        if (entry?.found?.name && entry.found.fields) {
          const id = extractDocId(entry.found.name);
          if (id) {
            docs.set(id, decodeFirestoreFields(entry.found.fields) as T);
          }
        } else if (entry?.missing) {
          const id = extractDocId(entry.missing);
          if (id) missingIds.push(id);
        }
      }
    }
    return { ok: true, docs, missingIds };
  } catch {
    return { ok: false, docs, missingIds };
  }
}

export type FirestoreBatchWriteOp =
  | { type: 'set'; collection: string; docId: string; data: Record<string, unknown> }
  | { type: 'delete'; collection: string; docId: string };

export async function fsBatchWrite(ops: FirestoreBatchWriteOp[]): Promise<boolean> {
  if (ops.length === 0) return true;
  const headers = await resolveAuthHeaders();
  if (!headers) return false;
  const commitUrl = `${getFirestoreBaseUrl()}:commit`;

  try {
    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const writes = chunk.map((op) => {
        const name = getFirestoreDocumentPath(op.collection, op.docId);
        if (op.type === 'delete') {
          return { delete: name };
        }
        return {
          update: {
            name,
            fields: encodeFirestoreFields(op.data),
          },
        };
      });
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes }),
        cache: 'no-store',
      });
      if (!res.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}
