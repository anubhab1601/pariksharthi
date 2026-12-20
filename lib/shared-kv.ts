export interface SharedKvConfig {
  url: string;
  token: string;
}

export function getSharedKvConfig(): SharedKvConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim() ||
    '';
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim() ||
    '';
  if (!url || !token) return null;
  return {
    url: url.replace(/\/+$/, ''),
    token,
  };
}

export function isSharedKvConfigured(): boolean {
  return Boolean(getSharedKvConfig());
}

type KvArg = string | number;
type KvCommand = KvArg[];

interface UpstashPipelineEntry {
  result?: unknown;
  error?: string;
}

async function execCommand(command: KvCommand): Promise<unknown> {
  const cfg = getSharedKvConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      cache: 'no-store',
    });
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as UpstashPipelineEntry;
    if (json && typeof json === 'object' && 'result' in json) {
      return json.result ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function kvPipeline(commands: KvCommand[]): Promise<unknown[] | null> {
  if (commands.length === 0) return [];
  const cfg = getSharedKvConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      cache: 'no-store',
    });
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as UpstashPipelineEntry[];
    if (!Array.isArray(json)) return null;
    return json.map((entry) => (entry?.error ? null : (entry?.result ?? null)));
  } catch {
    return null;
  }
}

export async function kvGetString(key: string): Promise<string | null> {
  const res = await execCommand(['GET', key]);
  return typeof res === 'string' ? res : null;
}

export async function kvSetString(
  key: string,
  value: string,
  ttlSeconds?: number
): Promise<boolean> {
  const cmd: KvCommand =
    ttlSeconds && ttlSeconds > 0
      ? ['SET', key, value, 'EX', Math.ceil(ttlSeconds)]
      : ['SET', key, value];
  const res = await execCommand(cmd);
  return res === 'OK';
}

export async function kvMGetStringsOrNull(
  keys: string[]
): Promise<Array<string | null> | null> {
  if (keys.length === 0) return [];
  const res = await execCommand(['MGET', ...keys]);
  if (!Array.isArray(res)) return null;
  return res.map((v) => (typeof v === 'string' ? v : null));
}

export async function kvMGetStrings(keys: string[]): Promise<Array<string | null>> {
  return (await kvMGetStringsOrNull(keys)) ?? keys.map(() => null);
}

export async function kvDelKeys(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await execCommand(['DEL', ...keys]);
}

export async function kvSAdd(key: string, ...members: string[]): Promise<void> {
  if (members.length === 0) return;
  await execCommand(['SADD', key, ...members]);
}

export async function kvSRem(key: string, ...members: string[]): Promise<void> {
  if (members.length === 0) return;
  await execCommand(['SREM', key, ...members]);
}

export async function kvSMembersOrNull(key: string): Promise<string[] | null> {
  const res = await execCommand(['SMEMBERS', key]);
  if (!Array.isArray(res)) return null;
  return res.filter((v): v is string => typeof v === 'string');
}

export async function kvSMembers(key: string): Promise<string[]> {
  return (await kvSMembersOrNull(key)) ?? [];
}

export async function kvHGet(key: string, field: string): Promise<string | null> {
  const res = await execCommand(['HGET', key, field]);
  return typeof res === 'string' ? res : null;
}

export async function kvHSet(key: string, field: string, value: string): Promise<void> {
  await execCommand(['HSET', key, field, value]);
}

export async function kvHDel(key: string, ...fields: string[]): Promise<void> {
  if (fields.length === 0) return;
  await execCommand(['HDEL', key, ...fields]);
}

export async function kvHGetAll(key: string): Promise<Record<string, string>> {
  const res = await execCommand(['HGETALL', key]);
  const out: Record<string, string> = {};
  if (Array.isArray(res)) {
    for (let i = 0; i + 1 < res.length; i += 2) {
      const k = res[i];
      const v = res[i + 1];
      if (typeof k === 'string' && typeof v === 'string') {
        out[k] = v;
      }
    }
  } else if (res && typeof res === 'object') {
    for (const [k, v] of Object.entries(res as Record<string, unknown>)) {
      if (typeof v === 'string') {
        out[k] = v;
      }
    }
  }
  return out;
}
