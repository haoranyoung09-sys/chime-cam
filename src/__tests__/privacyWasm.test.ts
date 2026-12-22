import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  inspectImageWasm,
  loadPrivacyWasmFromBytes,
  MAX_PHOTO_BYTES,
  sanitizeImageWasm,
  setPrivacyWasmInstanceForTests,
} from '../lib/privacyWasm';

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

function sha256Node(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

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
  const header = new Uint8Array([0xff, marker, (len >> 8) & 0xff, len & 0xff]);
  return concatBytes(header, payload);
}

function buildDirtyJpeg(): Uint8Array {
  const enc = new TextEncoder();
  const jfif = new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const exif = enc.encode('Exif\0\0GPSLatitude=39.9042,Device=iPhone16Pro');
  const xmp = enc.encode('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Private</x:xmpmeta>');
  const com = enc.encode('Hidden camera serial 987654');

  return concatBytes(
    new Uint8Array([0xff, 0xd8]),
    makeJpegSegment(0xe0, jfif),
    makeJpegSegment(0xe1, exif),
    makeJpegSegment(0xe1, xmp),
    makeJpegSegment(0xfe, com),
    makeJpegSegment(0xdb, new Uint8Array(65)),
    makeJpegSegment(0xc0, new Uint8Array([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
    makeJpegSegment(0xc4, new Uint8Array(20)),
    makeJpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0x78]),
    new Uint8Array([0xff, 0xd9]),
    enc.encode('<script>alert("polyglot")</script>'),
  );
}

function makePngChunk(type: string, payload: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const lenBuf = new Uint8Array(4);
  new DataView(lenBuf.buffer).setUint32(0, payload.length, false);
  const crcInput = concatBytes(typeBytes, payload);
  const crcBuf = new Uint8Array(4);
  new DataView(crcBuf.buffer).setUint32(0, crc32(crcInput), false);
  return concatBytes(lenBuf, typeBytes, payload, crcBuf);
}

function buildDirtyPng(): Uint8Array {
  const enc = new TextEncoder();
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const idat = new Uint8Array([0x78, 0x9c, 0x63, 0x60, 0, 0, 0, 2, 0, 1]);
  return concatBytes(
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('eXIf', enc.encode('II*\0GPS_SECRET')),
    makePngChunk('tEXt', enc.encode('Software\0SecretEditor')),
    makePngChunk('tIME', new Uint8Array([0x07, 0xea, 12, 22, 3, 0, 0])),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', new Uint8Array(0)),
    enc.encode('TRAILING_PAYLOAD'),
  );
}

function makeWebpChunk(fourcc: string, payload: Uint8Array): Uint8Array {
  const tag = new TextEncoder().encode(fourcc);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, payload.length, true);
  const pad = payload.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concatBytes(tag, size, payload, pad);
}

function buildDirtyWebp(): Uint8Array {
  const enc = new TextEncoder();
  // VP8X flags: ICC(0x20) | Alpha(0x10) | EXIF(0x08) | XMP(0x04) = 0x3C
  const vp8x = new Uint8Array([0x3c, 0, 0, 0, 0x0f, 0, 0, 0x0f, 0, 0]);
  const vp8 = new Uint8Array([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01]);
  const body = concatBytes(
    enc.encode('WEBP'),
    makeWebpChunk('VP8X', vp8x),
    makeWebpChunk('VP8 ', vp8),
    makeWebpChunk('EXIF', enc.encode('Exif\0\0GPS=SECRET')),
    makeWebpChunk('XMP ', enc.encode('<x:xmpmeta>Camera</x:xmpmeta>')),
  );
  const riffSize = new Uint8Array(4);
  new DataView(riffSize.buffer).setUint32(0, body.length, true);
  return concatBytes(enc.encode('RIFF'), riffSize, body, enc.encode('POLYGLOT'));
}

describe('Compiled Rust/WASM Privacy Engine (chime_privacy.wasm)', () => {
  beforeAll(async () => {
    const wasmPath = resolve(process.cwd(), 'src', 'wasm', 'chime_privacy.wasm');
    const wasmBytes = readFileSync(wasmPath);
    const exportsObj = await loadPrivacyWasmFromBytes(wasmBytes);
    setPrivacyWasmInstanceForTests(exportsObj);
  });

  it('validates generated ChimeCam PNG icons cleanly with matching SHA-256', async () => {
    for (const file of ['icon-192.png', 'icon-512.png']) {
      const bytes = new Uint8Array(
        readFileSync(resolve(process.cwd(), 'public', file)),
      );
      const res = await sanitizeImageWasm(bytes, MAX_PHOTO_BYTES);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.format).toBe('png');
        expect(res.mime).toBe('image/png');
        expect(res.sha256).toBe(sha256Node(res.bytes));
      }
    }
  });

  it('strips JPEG EXIF/GPS, XMP, COM comments, and trailing polyglot payload', async () => {
    const dirty = buildDirtyJpeg();
    const inspected = await inspectImageWasm(dirty);
    expect(inspected.ok).toBe(true);
    if (inspected.ok) {
      expect(inspected.strippedSegments).toBe(4);
      expect(inspected.strippedTags).toContain('APP1(EXIF/GPS)');
      expect(inspected.strippedTags).toContain('APP1(XMP)');
      expect(inspected.strippedTags).toContain('COM(COMMENT)');
      expect(inspected.strippedTags).toContain('TRAILING_DATA');
    }

    const res = await sanitizeImageWasm(dirty, MAX_PHOTO_BYTES);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const text = new TextDecoder('latin1').decode(res.bytes);
      expect(text).not.toContain('Exif');
      expect(text).not.toContain('GPS');
      expect(text).not.toContain('iPhone16Pro');
      expect(text).not.toContain('polyglot');
      expect(res.sha256).toBe(sha256Node(res.bytes));
      expect(res.bytes[0]).toBe(0xff);
      expect(res.bytes[1]).toBe(0xd8);
      expect(res.bytes[res.bytes.length - 2]).toBe(0xff);
      expect(res.bytes[res.bytes.length - 1]).toBe(0xd9);
    }
  });

  it('strips PNG eXIf/tEXt/tIME and trailing bytes, and rejects tampered CRC', async () => {
    const dirty = buildDirtyPng();
    const res = await sanitizeImageWasm(dirty, MAX_PHOTO_BYTES);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const text = new TextDecoder('latin1').decode(res.bytes);
      expect(text).not.toContain('GPS_SECRET');
      expect(text).not.toContain('SecretEditor');
      expect(text).not.toContain('TRAILING_PAYLOAD');
      expect(res.sha256).toBe(sha256Node(res.bytes));
    }

    // Tamper CRC byte inside IHDR
    const corrupted = new Uint8Array(dirty);
    corrupted[8 + 4 + 4 + 13 + 3] ^= 0xff;
    const err = await sanitizeImageWasm(corrupted, MAX_PHOTO_BYTES);
    expect(err.ok).toBe(false);
    if (!err.ok) {
      expect(err.errorCode).toBe('MALFORMED_IMAGE');
    }
  });

  it('strips WebP EXIF/XMP, clears VP8X flags, and updates RIFF header length', async () => {
    const dirty = buildDirtyWebp();
    const res = await sanitizeImageWasm(dirty, MAX_PHOTO_BYTES);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const text = new TextDecoder('latin1').decode(res.bytes);
      expect(text).not.toContain('GPS=SECRET');
      expect(text).not.toContain('xmpmeta');
      expect(text).not.toContain('POLYGLOT');
      // RIFF size at offset 4..8 must equal output length - 8
      const riffSize = new DataView(
        res.bytes.buffer,
        res.bytes.byteOffset + 4,
        4,
      ).getUint32(0, true);
      expect(riffSize + 8).toBe(res.bytes.length);
      // VP8X flags byte (offset 20) keeps Alpha (0x10) only
      expect(res.bytes[20]).toBe(0x10);
      expect(res.sha256).toBe(sha256Node(res.bytes));
    }
  });

  it('rejects empty inputs, spoofed SVG/HTML/GIF, and enforces exact size boundary', async () => {
    const empty = await sanitizeImageWasm(new Uint8Array(0), MAX_PHOTO_BYTES);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errorCode).toBe('EMPTY_INPUT');

    const svg = await sanitizeImageWasm(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      MAX_PHOTO_BYTES,
    );
    expect(svg.ok).toBe(false);
    if (!svg.ok) expect(svg.errorCode).toBe('UNSUPPORTED_FORMAT');

    const dirtyJpeg = buildDirtyJpeg();
    const okRes = await sanitizeImageWasm(dirtyJpeg, MAX_PHOTO_BYTES);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      // Exact sanitized size succeeds
      const exactRes = await sanitizeImageWasm(dirtyJpeg, okRes.sanitizedSize);
      expect(exactRes.ok).toBe(true);

      // 1 byte smaller fails with PAYLOAD_TOO_LARGE
      const tooSmall = await sanitizeImageWasm(dirtyJpeg, okRes.sanitizedSize - 1);
      expect(tooSmall.ok).toBe(false);
      if (!tooSmall.ok) expect(tooSmall.errorCode).toBe('PAYLOAD_TOO_LARGE');
    }
  });

  it('rejects malformed/truncated JPEG, PNG, and WebP containers cleanly over WASM ABI', async () => {
    const emptyJpeg = await sanitizeImageWasm(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect(emptyJpeg.ok).toBe(false);
    if (!emptyJpeg.ok) expect(emptyJpeg.errorCode).toBe('MALFORMED_IMAGE');

    const badJpegSeg = await sanitizeImageWasm(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01]),
    );
    expect(badJpegSeg.ok).toBe(false);
    if (!badJpegSeg.ok) expect(badJpegSeg.errorCode).toBe('MALFORMED_IMAGE');

    const badWebp = await sanitizeImageWasm(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 2, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    );
    expect(badWebp.ok).toBe(false);
    if (!badWebp.ok) expect(badWebp.errorCode).toBe('MALFORMED_IMAGE');

    // Nested JPEG SOI (0xFF 0xD8) and illegal 0x00 marker outside scan
    const nestedSoi = await sanitizeImageWasm(new Uint8Array([0xff, 0xd8, 0xff, 0xd8, 0xff, 0xd9]));
    expect(nestedSoi.ok).toBe(false);
    if (!nestedSoi.ok) expect(nestedSoi.errorCode).toBe('MALFORMED_IMAGE');

    const badZeroMarker = await sanitizeImageWasm(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]));
    expect(badZeroMarker.ok).toBe(false);
    if (!badZeroMarker.ok) expect(badZeroMarker.errorCode).toBe('MALFORMED_IMAGE');

    // PNG with zero width in IHDR
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const zeroIhdr = concatBytes(
      sig,
      makePngChunk('IHDR', new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
      makePngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x60, 0, 0, 0, 2, 0, 1])),
      makePngChunk('IEND', new Uint8Array(0)),
    );
    const zeroPng = await sanitizeImageWasm(zeroIhdr);
    expect(zeroPng.ok).toBe(false);
    if (!zeroPng.ok) expect(zeroPng.errorCode).toBe('MALFORMED_IMAGE');
  });

  it('accepts WebP with odd-length final chunk missing EOF pad and normalizes RIFF size', async () => {
    const enc = new TextEncoder();
    const vp8Odd = new Uint8Array([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01]); // 7 bytes
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, vp8Odd.length, true);
    const body = concatBytes(enc.encode('WEBP'), enc.encode('VP8 '), size, vp8Odd); // no trailing 0 pad
    const riffSize = new Uint8Array(4);
    new DataView(riffSize.buffer).setUint32(0, body.length, true);
    const webp = concatBytes(enc.encode('RIFF'), riffSize, body);

    const res = await sanitizeImageWasm(webp, MAX_PHOTO_BYTES);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const normalizedRiffSize = new DataView(
        res.bytes.buffer,
        res.bytes.byteOffset + 4,
        4,
      ).getUint32(0, true);
      expect(normalizedRiffSize + 8).toBe(res.bytes.length);
      expect(normalizedRiffSize % 2).toBe(0);
      expect(res.sha256).toBe(sha256Node(res.bytes));
    }
  });
});
