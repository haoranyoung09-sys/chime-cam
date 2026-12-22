import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadPrivacyWasmFromBytes,
  MAX_PHOTO_BYTES,
  setPrivacyWasmInstanceForTests,
} from '../lib/privacyWasm';

const mockCompress = vi.fn();

vi.mock('browser-image-compression', () => ({
  default: (...args: unknown[]) => mockCompress(...args),
}));

import { processPhotoForUpload } from '../lib/imagePipeline';

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function makeJpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  return concatBytes(
    new Uint8Array([0xff, marker, (len >> 8) & 0xff, len & 0xff]),
    payload,
  );
}

function buildValidJpeg(scanByteCount = 32, includeExif = true): Uint8Array {
  const enc = new TextEncoder();
  const segments: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  if (includeExif) {
    segments.push(makeJpegSegment(0xe1, enc.encode('Exif\0\0GPS=39.9042,Device=iPhone16Pro')));
  }
  segments.push(
    makeJpegSegment(0xdb, new Uint8Array(65)),
    makeJpegSegment(0xc0, new Uint8Array([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
    makeJpegSegment(0xc4, new Uint8Array(20)),
    makeJpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array(scanByteCount).fill(0x55),
    new Uint8Array([0xff, 0xd9]),
  );
  return concatBytes(...segments);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, payload: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const lenBuf = new Uint8Array(4);
  new DataView(lenBuf.buffer).setUint32(0, payload.length, false);
  const crcBuf = new Uint8Array(4);
  new DataView(crcBuf.buffer).setUint32(0, crc32(concatBytes(typeBytes, payload)), false);
  return concatBytes(lenBuf, typeBytes, payload, crcBuf);
}

function buildValidPng(idatSize: number): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return concatBytes(
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('tEXt', new TextEncoder().encode('Author\0Phone')),
    makePngChunk('IDAT', new Uint8Array(idatSize).fill(0x42)),
    makePngChunk('IEND', new Uint8Array(0)),
  );
}

function toFile(bytes: Uint8Array, name: string, type: string): File {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return new File([buf], name, { type });
}

describe('processPhotoForUpload end-to-end pipeline with real Rust/WASM', () => {
  beforeAll(async () => {
    const wasmPath = resolve(process.cwd(), 'src', 'wasm', 'chime_privacy.wasm');
    const exportsObj = await loadPrivacyWasmFromBytes(readFileSync(wasmPath));
    setPrivacyWasmInstanceForTests(exportsObj);
  });

  beforeEach(() => {
    mockCompress.mockReset();
  });

  it('rejects empty files and spoofed SVG files BEFORE calling browser-image-compression', async () => {
    await expect(processPhotoForUpload(toFile(new Uint8Array(0), 'empty.jpg', 'image/jpeg'))).rejects.toThrow(
      /为空/,
    );

    const spoofed = toFile(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      'avatar.jpg',
      'image/jpeg',
    );
    await expect(processPhotoForUpload(spoofed)).rejects.toThrow(/仅支持 JPEG、PNG、WebP/);
    expect(mockCompress).not.toHaveBeenCalled();
  });

  it('transcodes oversized (>500KB) PNG directly to JPEG on Stage 2 to avoid main-thread UPNG freeze', async () => {
    const bigPng = buildValidPng(MAX_PHOTO_BYTES + 20_000);
    const smallCleanJpeg = buildValidJpeg(128, false);
    mockCompress.mockResolvedValueOnce(toFile(smallCleanJpeg, 'out.jpg', 'image/jpeg'));

    const result = await processPhotoForUpload(toFile(bigPng, 'screenshot.png', 'image/png'));

    expect(mockCompress).toHaveBeenCalledTimes(1);
    const [, options] = mockCompress.mock.calls[0] as [File, Record<string, unknown>];
    expect(options.useWebWorker).toBe(false);
    expect(options.preserveExif).toBe(false);
    expect(options.fileType).toBe('image/jpeg');
    expect(result.format).toBe('jpeg');
    expect(result.finalSize).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    expect(result.strippedTags).toContain('PNG(tEXt)');
    expect(result.sha256).toBe(createHash('sha256').update(result.bytes).digest('hex'));
    URL.revokeObjectURL(result.previewUrl);
  });

  it('retries with tighter JPEG fallback passes when Pass 1 exceeds 500KB and strips remaining EXIF', async () => {
    const rawJpeg = buildValidJpeg(256, true);
    const oversizedPass1 = buildValidJpeg(MAX_PHOTO_BYTES + 4096, true);
    const compactPass2 = buildValidJpeg(512, true);

    mockCompress
      .mockResolvedValueOnce(toFile(oversizedPass1, 'pass1.jpg', 'image/jpeg'))
      .mockResolvedValueOnce(toFile(compactPass2, 'pass2.jpg', 'image/jpeg'));

    const result = await processPhotoForUpload(toFile(rawJpeg, 'photo.jpg', 'image/jpeg'));

    expect(mockCompress).toHaveBeenCalledTimes(2);
    const [, secondOpts] = mockCompress.mock.calls[1] as [File, Record<string, unknown>];
    expect(secondOpts.fileType).toBe('image/jpeg');
    expect(secondOpts.maxWidthOrHeight).toBe(1080);

    expect(result.finalSize).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    const text = new TextDecoder('latin1').decode(result.bytes);
    expect(text).not.toContain('Exif');
    expect(text).not.toContain('iPhone16Pro');
    expect(result.strippedTags).toContain('APP1(EXIF/GPS)');
    URL.revokeObjectURL(result.previewUrl);
  });
});
