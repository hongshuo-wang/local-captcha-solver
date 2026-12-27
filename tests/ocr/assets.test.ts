import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const assets = [
  {
    path: 'public/models/captcha-ctc.onnx',
    size: 2_247_919,
    sha256: 'b9dff3c3e3d108fa621b4b6480b07f4b59e03268ef4190d7a47b1b0e7b5bd54b',
  },
  {
    path: 'public/models/captcha-ctc.json',
    size: 768,
    sha256: 'efebc4c5e6a9de3d3cdf0a58d482a869f801352dd2ab8da73dc6f2baa8f29a5a',
  },
  {
    path: 'public/ort/ort-wasm-simd-threaded.wasm',
    size: 14_848_852,
    sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
  },
  {
    path: 'public/ort/ort-wasm-simd-threaded.mjs',
    size: 24_738,
    sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  },
  {
    path: 'third_party/onnxruntime-ThirdPartyNotices.txt',
    size: 325_054,
    gitBlobSha: 'fbd9f9a95f6013d8ecaef81e02b0033e5882a675',
  },
] as const;

describe('pinned OCR assets', () => {
  for (const asset of assets) {
    it(`${asset.path} has the pinned identity`, async () => {
      const absolutePath = resolve(asset.path);
      const file = await stat(absolutePath);

      expect(file.isFile()).toBe(true);
      expect(file.size).toBe(asset.size);

      if ('gitBlobSha' in asset) {
        const bytes = await readFile(absolutePath);
        const hash = createHash('sha1')
          .update(`blob ${bytes.byteLength}\0`)
          .update(bytes)
          .digest('hex');

        expect(hash).toBe(asset.gitBlobSha);
      }

      if ('sha256' in asset) {
        const bytes = await readFile(absolutePath);
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256);
      }
    });
  }

  it('contains only the selected ONNX Runtime pair', async () => {
    await expect(readdir(resolve('public/ort')).then((entries) => entries.sort())).resolves.toEqual([
      'ort-wasm-simd-threaded.mjs',
      'ort-wasm-simd-threaded.wasm',
    ]);
  });

  it('contains only the selected production OCR model pair', async () => {
    await expect(readdir(resolve('public/models')).then((entries) => entries.sort())).resolves.toEqual([
      'captcha-ctc.json',
      'captcha-ctc.onnx',
    ]);
  });
});
