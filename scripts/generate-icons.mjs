/**
 * Pure-Node generator for crisp, anti-aliased ChimeCam PWA PNG icons
 * (192x192 and 512x512). Zero external dependencies required.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(__dirname, '..', 'public');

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

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBytes, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function blend(dst, src, alpha) {
  const a = clamp(alpha, 0, 1);
  return [
    dst[0] * (1 - a) + src[0] * a,
    dst[1] * (1 - a) + src[1] * a,
    dst[2] * (1 - a) + src[2] * a,
  ];
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

function renderChimeIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.4 / size; // smooth pixel-width anti-aliasing

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords in [-1, 1]
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      // Warm cream-to-sand subtle diagonal gradient background (full-bleed for iOS squircle mask)
      const grad = clamp((nx * 0.35 + ny * 0.65 + 1) * 0.5, 0, 1);
      let rgb = [
        250 - grad * 11, // #FAF7F2 -> #EFE6D8
        246 - grad * 16,
        240 - grad * 24,
      ];

      // Warm terracotta camera body card
      const bodyDist = sdRoundedBox(nx, ny + 0.03, 0.58, 0.44, 0.16);
      const bodyAlpha = 1 - smoothstep(-aa, aa, bodyDist);
      const bodyGrad = clamp((ny + 0.5) * 0.9, 0, 1);
      const bodyColor = [
        224 - bodyGrad * 20, // #E07A5F -> #CC6044
        122 - bodyGrad * 24,
        95 - bodyGrad * 20,
      ];
      rgb = blend(rgb, bodyColor, bodyAlpha);

      // Camera top viewfinder hump
      const humpDist = sdRoundedBox(nx, ny + 0.45, 0.21, 0.11, 0.06);
      const humpAlpha = 1 - smoothstep(-aa, aa, humpDist);
      rgb = blend(rgb, [218, 114, 88], humpAlpha);

      // Outer lens ring (warm cream)
      const distLens = Math.hypot(nx, ny - 0.03);
      const outerRing = 1 - smoothstep(0.28 - aa, 0.28 + aa, distLens);
      rgb = blend(rgb, [252, 249, 244], outerRing);

      // Dark espresso lens barrel
      const innerBarrel = 1 - smoothstep(0.21 - aa, 0.21 + aa, distLens);
      rgb = blend(rgb, [42, 36, 30], innerBarrel);

      // Subtle clock / chime ring inside lens (represents hourly photo rhythm)
      const chimeRing =
        (1 - smoothstep(0.145 - aa, 0.145 + aa, distLens)) *
        smoothstep(0.115 - aa, 0.115 + aa, distLens);
      rgb = blend(rgb, [224, 122, 95], chimeRing);

      // Lens glass highlight dot (top-left reflection)
      const glintDist = Math.hypot(nx + 0.075, ny + 0.05);
      const glint = 1 - smoothstep(0.048 - aa, 0.048 + aa, glintDist);
      rgb = blend(rgb, [255, 252, 248], glint * 0.85);

      // Center chime pivot dot
      const centerDot = 1 - smoothstep(0.036 - aa, 0.036 + aa, distLens);
      rgb = blend(rgb, [250, 247, 242], centerDot);

      // Flash / privacy indicator dot on top-right of camera body
      const flashDist = Math.hypot(nx - 0.36, ny + 0.24);
      const flashAlpha = 1 - smoothstep(0.052 - aa, 0.052 + aa, flashDist);
      rgb = blend(rgb, [250, 247, 242], flashAlpha * 0.92);

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(clamp(rgb[0], 0, 255));
      rgba[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      rgba[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      rgba[idx + 3] = 255;
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(publicDir, { recursive: true });
for (const size of [192, 512]) {
  const png = renderChimeIcon(size);
  const outPath = resolve(publicDir, `icon-${size}.png`);
  writeFileSync(outPath, png);
  console.log(`[generate-icons] Wrote ${outPath} (${png.length} bytes)`);
}
