import QRCode from 'qrcode';

export interface QrRenderOutput {
  qrDataUrl: string;
  renderMs: number;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Renders a crisp high-contrast QR SVG Data URL without touching the DOM.
 * Works identically inside Web Workers and Node environments.
 */
export async function renderQrSvgDataUrl(joinUrl: string): Promise<string> {
  const svgString = await QRCode.toString(joinUrl, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 480,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
}

/**
 * Computes QR modules matrix + PNG/SVG Data URL off the main thread when
 * `OffscreenCanvas` is available, falling back cleanly to SVG Data URL.
 */
export async function precomputeQrAssetOffThread(joinUrl: string): Promise<QrRenderOutput> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const qr = QRCode.create(joinUrl, { errorCorrectionLevel: 'M' });
      const moduleCount = qr.modules.size;
      const margin = 2;
      const totalModules = moduleCount + margin * 2;
      const targetPx = 480;
      const scale = Math.max(2, Math.floor(targetPx / totalModules));
      const canvasSize = totalModules * scale;

      const canvas = new OffscreenCanvas(canvasSize, canvasSize);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvasSize, canvasSize);
        ctx.fillStyle = '#0f172a';

        const data = qr.modules.data;
        for (let row = 0; row < moduleCount; row += 1) {
          for (let col = 0; col < moduleCount; col += 1) {
            if (data[row * moduleCount + col]) {
              ctx.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
            }
          }
        }

        const blob = await canvas.convertToBlob({ type: 'image/png' });
        const buffer = await blob.arrayBuffer();
        const dataUrl = `data:image/png;base64,${arrayBufferToBase64(buffer)}`;
        const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        return {
          qrDataUrl: dataUrl,
          renderMs: Math.max(0, endedAt - startedAt),
        };
      }
    } catch {
      // Fall through to pure-JS SVG Data URL
    }
  }

  const svgDataUrl = await renderQrSvgDataUrl(joinUrl);
  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    qrDataUrl: svgDataUrl,
    renderMs: Math.max(0, endedAt - startedAt),
  };
}
