import { precomputeQrAssetOffThread } from './qr-worker-logic';
import { PublicClassroomSession } from './types';

export interface QrWorkerRequest {
  requestId: string;
  sessionId: string;
  origin: string;
}

export interface QrWorkerResponse {
  requestId: string;
  ok: boolean;
  error?: string;
  payload?: {
    token: string;
    joinUrl: string;
    qrDataUrl: string;
    expiresAt: number;
    serverNow: number;
    ttlSeconds: number;
    session?: PublicClassroomSession;
    fetchedAt: number;
    renderMs: number;
  };
}

interface WorkerScopeMinimal {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<QrWorkerRequest>) => void
  ) => void;
  postMessage: (message: QrWorkerResponse) => void;
}

const workerScope = globalThis as unknown as WorkerScopeMinimal;

workerScope.addEventListener('message', async (event: MessageEvent<QrWorkerRequest>) => {
  const { requestId, sessionId, origin } = event.data;
  try {
    const res = await fetch(`${origin}/api/sessions/${sessionId}/qr?tokenOnly=1`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    });

    const data = (await res.json()) as {
      token?: string;
      joinUrl?: string;
      qrDataUrl?: string;
      expiresAt?: number;
      serverNow?: number;
      ttlSeconds?: number;
      session?: PublicClassroomSession;
      error?: string;
    };

    if (!res.ok || !data.token || !data.joinUrl) {
      workerScope.postMessage({
        requestId,
        ok: false,
        error: data.error || 'Unable to refresh QR code.',
      });
      return;
    }

    // Offload QR matrix & PNG/SVG image pre-computation completely off the main thread
    const rendered = await precomputeQrAssetOffThread(data.joinUrl);

    workerScope.postMessage({
      requestId,
      ok: true,
      payload: {
        token: data.token,
        joinUrl: data.joinUrl,
        qrDataUrl: rendered.qrDataUrl || data.qrDataUrl || '',
        expiresAt: data.expiresAt ?? Date.now() + 45_000,
        serverNow: data.serverNow ?? Date.now(),
        ttlSeconds: data.ttlSeconds ?? 10,
        session: data.session,
        fetchedAt: Date.now(),
        renderMs: rendered.renderMs,
      },
    });
  } catch (err) {
    workerScope.postMessage({
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to refresh QR code.',
    });
  }
});
