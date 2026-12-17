import test from 'node:test';
import assert from 'node:assert/strict';
import { precomputeQrAssetOffThread, renderQrSvgDataUrl } from './qr-worker-logic';

test('renderQrSvgDataUrl generates a valid encoded SVG data URL', async () => {
  const url = await renderQrSvgDataUrl('https://cgu.example/student/join?token=abc.123');
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.ok(decoded.includes('<svg'));
  assert.ok(decoded.includes('viewBox'));
});

test('precomputeQrAssetOffThread produces a usable QR asset and render timing', async () => {
  const output = await precomputeQrAssetOffThread('https://cgu.example/student/join?token=xyz.456');
  assert.ok(
    output.qrDataUrl.startsWith('data:image/png;base64,') ||
      output.qrDataUrl.startsWith('data:image/svg+xml;charset=utf-8,')
  );
  assert.ok(output.renderMs >= 0);
});
