import imageCompression from 'browser-image-compression';
import {
  inspectImageWasm,
  MAX_PHOTO_BYTES,
  sanitizeImageWasm,
  type ImageFormat,
  type ImageMime,
} from './privacyWasm';

export interface ProcessedPhoto {
  blob: Blob;
  bytes: Uint8Array;
  format: ImageFormat;
  mime: ImageMime;
  originalSize: number;
  finalSize: number;
  metadataBytesRemoved: number;
  strippedSegments: number;
  strippedTags: string[];
  sha256: string;
  previewUrl: string;
}

const MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB safety guard before reading into WASM

async function compressLocally(
  file: File,
  options: {
    maxSizeMB: number;
    maxWidthOrHeight: number;
    initialQuality?: number;
    fileType?: ImageMime;
  },
): Promise<File> {
  // Explicitly set useWebWorker: false so browser-image-compression never fetches
  // external scripts from cdn.jsdelivr.net (preserves offline PWA reliability & privacy).
  return imageCompression(file, {
    ...options,
    useWebWorker: false,
    preserveExif: false,
  });
}

function mapPrivacyErrorToZh(code: string, fallback: string): string {
  switch (code) {
    case 'EMPTY_INPUT':
      return '所选文件为空，请重新拍照或选择照片';
    case 'UNSUPPORTED_FORMAT':
      return '仅支持 JPEG、PNG、WebP 照片（Rust 安全引擎已拦截不支持或伪装的文件）';
    case 'MALFORMED_IMAGE':
      return '图片文件已损坏或结构异常，无法安全处理';
    case 'PAYLOAD_TOO_LARGE':
      return '压缩后仍超过 500KB 限制，请尝试重新拍摄';
    default:
      return fallback;
  }
}

/**
 * End-to-end client-side privacy & compression pipeline:
 * 1. Rust/WASM magic-byte & container validation (blocks spoofed SVG/HTML/scripts)
 * 2. browser-image-compression (<= 1280px, <= 480KB, orientation-normalized)
 * 3. Rust/WASM strict EXIF/GPS/XMP/IPTC/comment/trailing-byte stripping, <=500KB enforcement, SHA-256 hash
 */
export async function processPhotoForUpload(file: File): Promise<ProcessedPhoto> {
  if (file.size === 0) {
    throw new Error('所选文件为空，请重新拍照或选择照片');
  }
  if (file.size > MAX_RAW_INPUT_BYTES) {
    throw new Error('原图超过 25MB 上限，请选择更小的照片');
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());

  // Stage 1: Rust/WASM pre-inspection on raw bytes BEFORE any DOM/canvas decoding
  const inspection = await inspectImageWasm(rawBytes);
  if (!inspection.ok) {
    throw new Error(mapPrivacyErrorToZh(inspection.errorCode, inspection.errorMessage));
  }

  // Normalize File MIME using Rust-verified magic-byte type (handles empty browser MIME)
  const rawBuffer = new ArrayBuffer(rawBytes.byteLength);
  new Uint8Array(rawBuffer).set(rawBytes);
  const verifiedFile = new File([rawBuffer], file.name || `photo.${inspection.format}`, {
    type: inspection.mime,
  });

  // Stage 2: Client-side compression (max 1280px, target <= 480KB, 100% local).
  // Oversized PNGs (e.g. high-res screenshots) are transcoded directly to JPEG to avoid
  // slow main-thread UPNG quantization loops and guarantee reliable <= 500KB output.
  const preferredMime: ImageMime | undefined =
    inspection.format === 'png' && rawBytes.byteLength > MAX_PHOTO_BYTES
      ? 'image/jpeg'
      : undefined;

  const compressedFile = await compressLocally(verifiedFile, {
    maxSizeMB: 0.45,
    maxWidthOrHeight: 1280,
    initialQuality: 0.84,
    fileType: preferredMime,
  });

  // Stage 3: Rust/WASM strict metadata stripping + <= 500KB enforcement + SHA-256
  let compressedBytes = new Uint8Array(await compressedFile.arrayBuffer());
  let sanitized = await sanitizeImageWasm(compressedBytes, MAX_PHOTO_BYTES);

  // Adaptive JPEG fallback retries if first pass still exceeded 500KB
  const fallbackPasses = [
    { maxSizeMB: 0.34, maxWidthOrHeight: 1080, initialQuality: 0.72, fileType: 'image/jpeg' as const },
    { maxSizeMB: 0.24, maxWidthOrHeight: 960, initialQuality: 0.6, fileType: 'image/jpeg' as const },
  ];

  for (const pass of fallbackPasses) {
    if (sanitized.ok || sanitized.errorCode !== 'PAYLOAD_TOO_LARGE') break;
    const tighterFile = await compressLocally(verifiedFile, pass);
    compressedBytes = new Uint8Array(await tighterFile.arrayBuffer());
    sanitized = await sanitizeImageWasm(compressedBytes, MAX_PHOTO_BYTES);
  }

  if (!sanitized.ok) {
    throw new Error(mapPrivacyErrorToZh(sanitized.errorCode, sanitized.errorMessage));
  }

  // Merge original metadata stripped (by canvas re-encode + Rust) and post-compress metadata stripped by Rust
  const mergedTags = Array.from(
    new Set([...inspection.strippedTags, ...sanitized.strippedTags]),
  );
  const totalMetadataRemoved = Math.max(
    inspection.metadataBytesRemoved,
    sanitized.metadataBytesRemoved,
  );
  const totalStrippedSegments = Math.max(
    inspection.strippedSegments,
    sanitized.strippedSegments,
  );

  // Copy bytes into a clean ArrayBuffer for strict BlobPart compatibility
  const cleanBuffer = new ArrayBuffer(sanitized.bytes.byteLength);
  new Uint8Array(cleanBuffer).set(sanitized.bytes);
  const blob = new Blob([cleanBuffer], { type: sanitized.mime });
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    bytes: sanitized.bytes,
    format: sanitized.format,
    mime: sanitized.mime,
    originalSize: file.size,
    finalSize: sanitized.sanitizedSize,
    metadataBytesRemoved: totalMetadataRemoved,
    strippedSegments: totalStrippedSegments,
    strippedTags: mergedTags,
    sha256: sanitized.sha256,
    previewUrl,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
