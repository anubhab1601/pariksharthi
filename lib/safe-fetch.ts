export interface SafeFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

/**
 * Fetches JSON safely without ever throwing "Unexpected token '<', '<!doctype'..."
 * when an API route returns an HTML error page, redirect, or empty body.
 */
export async function safeFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchResult<T>> {
  try {
    const mergedHeaders = new Headers(init?.headers);
    if (!mergedHeaders.has('X-Requested-With')) {
      mergedHeaders.set('X-Requested-With', 'XMLHttpRequest');
    }
    const res = await fetch(input, {
      ...init,
      credentials: init?.credentials ?? 'include',
      headers: mergedHeaders,
    });
    const contentType = res.headers.get('content-type') ?? '';
    const text = await res.text();

    let parsed: T | null = null;
    const trimmed = text.trim();
    const looksLikeJson =
      contentType.includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');

    if (trimmed && looksLikeJson) {
      try {
        parsed = JSON.parse(trimmed) as T;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const apiError =
        parsed &&
        typeof parsed === 'object' &&
        'error' in parsed &&
        typeof (parsed as Record<string, unknown>).error === 'string'
          ? ((parsed as Record<string, unknown>).error as string)
          : null;

      return {
        ok: false,
        status: res.status,
        data: parsed,
        error:
          apiError ||
          (res.status === 404
            ? 'Session or endpoint was not found. Please refresh and try again.'
            : `Server returned an unexpected response (${res.status}).`),
      };
    }

    if (!parsed) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: 'The server returned a non-JSON response. Please retry in a moment.',
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
      error: null,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Network connection error. Please check your connection and try again.',
    };
  }
}
