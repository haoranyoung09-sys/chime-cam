import wasmUrl from '../wasm/chime_privacy.wasm?url';

export const MAX_PHOTO_BYTES = 500 * 1024; // 512,000 bytes (500 KB)

export type ImageFormat = 'jpeg' | 'png' | 'webp';
export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface WasmInspectResult {
  ok: true;
  format: ImageFormat;
  mime: ImageMime;
  originalSize: number;
  metadataBytesRemoved: number;
  strippedSegments: number;
  strippedTags: string[];
}

export interface WasmSanitizeResult {
  ok: true;
  format: ImageFormat;
  mime: ImageMime;
  originalSize: number;
  sanitizedSize: number;
  metadataBytesRemoved: number;
  strippedSegments: number;
  strippedTags: string[];
  sha256: string;
  bytes: Uint8Array;
}

export interface WasmErrorResult {
  ok: false;
  errorCode: string;
  errorMessage: string;
}

interface PrivacyWasmExports {
  memory: WebAssembly.Memory;
  wasm_alloc: (len: number) => number;
  wasm_dealloc: (ptr: number, len: number) => void;
  wasm_result_ptr: () => number;
  wasm_result_len: () => number;
  wasm_clear_result: () => void;
  wasm_inspect_image: (ptr: number, len: number) => number;
  wasm_sanitize_image: (ptr: number, len: number, maxBytes: number) => number;
}

let cachedExportsPromise: Promise<PrivacyWasmExports> | null = null;
const decoder = new TextDecoder();

function asExports(instance: WebAssembly.Instance): PrivacyWasmExports {
  return instance.exports as unknown as PrivacyWasmExports;
}

export async function loadPrivacyWasmFromBytes(
  wasmBytes: BufferSource,
): Promise<PrivacyWasmExports> {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  return asExports(instance);
}

async function instantiateBrowserWasm(): Promise<PrivacyWasmExports> {
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch privacy WASM module (${response.status})`);
  }

  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const { instance } = await WebAssembly.instantiateStreaming(response.clone(), {});
      return asExports(instance);
    } catch {
      // Fallback when dev/CDN serves WASM without application/wasm MIME type
    }
  }

  const buffer = await response.arrayBuffer();
  return loadPrivacyWasmFromBytes(buffer);
}

export function getPrivacyWasm(): Promise<PrivacyWasmExports> {
  if (!cachedExportsPromise) {
    cachedExportsPromise = instantiateBrowserWasm().catch((err) => {
      cachedExportsPromise = null;
      throw err;
    });
  }
  return cachedExportsPromise;
}

/** Allows tests to inject a locally read WASM binary without browser fetch. */
export function setPrivacyWasmInstanceForTests(exportsObj: PrivacyWasmExports | null): void {
  cachedExportsPromise = exportsObj ? Promise.resolve(exportsObj) : null;
}

function readEnvelope(exportsObj: PrivacyWasmExports): {
  meta: Record<string, unknown>;
  payload: Uint8Array;
} {
  const ptr = exportsObj.wasm_result_ptr();
  const len = exportsObj.wasm_result_len();
  if (len < 4) {
    throw new Error('Malformed WASM response envelope');
  }

  // Always obtain a fresh view after WASM execution in case memory grew
  const fullView = new Uint8Array(exportsObj.memory.buffer, ptr, len);
  const metaLen = new DataView(
    exportsObj.memory.buffer,
    ptr,
    4,
  ).getUint32(0, true);

  if (4 + metaLen > len) {
    throw new Error('Truncated WASM metadata header');
  }

  const metaJson = decoder.decode(fullView.subarray(4, 4 + metaLen));
  const payload = fullView.slice(4 + metaLen);
  exportsObj.wasm_clear_result();

  return {
    meta: JSON.parse(metaJson) as Record<string, unknown>,
    payload,
  };
}

export async function inspectImageWasm(
  input: Uint8Array,
): Promise<WasmInspectResult | WasmErrorResult> {
  const wasm = await getPrivacyWasm();
  const len = input.byteLength;
  const ptr = wasm.wasm_alloc(Math.max(1, len));
  if (ptr === 0) {
    throw new Error('WASM allocation failed');
  }

  try {
    if (len > 0) {
      new Uint8Array(wasm.memory.buffer, ptr, len).set(input);
    }
    wasm.wasm_inspect_image(ptr, len);
    const { meta } = readEnvelope(wasm);
    if (!meta.ok) {
      return {
        ok: false,
        errorCode: String(meta.errorCode ?? 'UNKNOWN'),
        errorMessage: String(meta.errorMessage ?? 'Inspection failed'),
      };
    }
    return {
      ok: true,
      format: meta.format as ImageFormat,
      mime: meta.mime as ImageMime,
      originalSize: Number(meta.originalSize),
      metadataBytesRemoved: Number(meta.metadataBytesRemoved),
      strippedSegments: Number(meta.strippedSegments),
      strippedTags: Array.isArray(meta.strippedTags)
        ? (meta.strippedTags as string[])
        : [],
    };
  } finally {
    wasm.wasm_dealloc(ptr, Math.max(1, len));
  }
}

export async function sanitizeImageWasm(
  input: Uint8Array,
  maxBytes: number = MAX_PHOTO_BYTES,
): Promise<WasmSanitizeResult | WasmErrorResult> {
  const wasm = await getPrivacyWasm();
  const len = input.byteLength;
  const ptr = wasm.wasm_alloc(Math.max(1, len));
  if (ptr === 0) {
    throw new Error('WASM allocation failed');
  }

  try {
    if (len > 0) {
      new Uint8Array(wasm.memory.buffer, ptr, len).set(input);
    }
    wasm.wasm_sanitize_image(ptr, len, maxBytes);
    const { meta, payload } = readEnvelope(wasm);
    if (!meta.ok) {
      return {
        ok: false,
        errorCode: String(meta.errorCode ?? 'UNKNOWN'),
        errorMessage: String(meta.errorMessage ?? 'Sanitization failed'),
      };
    }
    return {
      ok: true,
      format: meta.format as ImageFormat,
      mime: meta.mime as ImageMime,
      originalSize: Number(meta.originalSize),
      sanitizedSize: Number(meta.sanitizedSize),
      metadataBytesRemoved: Number(meta.metadataBytesRemoved),
      strippedSegments: Number(meta.strippedSegments),
      strippedTags: Array.isArray(meta.strippedTags)
        ? (meta.strippedTags as string[])
        : [],
      sha256: String(meta.sha256),
      bytes: payload,
    };
  } finally {
    wasm.wasm_dealloc(ptr, Math.max(1, len));
  }
}
