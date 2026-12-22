/**
 * Pure-Node generator for crisp, 4x supersampled ChimeCam PWA PNG icons
 * (192x192 and 512x512). Zero external dependencies required.
 *
 * Design: Precision obsidian-glass surface with a minimalist open-"C"
 * optical ring (monogram + aperture + hourly dial) and a single vermilion
 * chime dot seated on its orbital track.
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

// Signed distance to a symmetric open-C circular arc centered at (0, 0)
// whose opening faces +X (angle 0) with half-gap `gapRad`.
function sdOpenCArc(px, py, radius, halfStroke, gapRad) {
  const angle = Math.abs(Math.atan2(py, px));
  if (angle >= gapRad) {
    return Math.abs(Math.hypot(px, py) - radius) - halfStroke;
  }
  const capX = radius * Math.cos(gapRad);
  const capY = radius * Math.sin(gapRad);
  return Math.hypot(px - capX, Math.abs(py) - capY) - halfStroke;
}

const ARC_RADIUS = 0.45;
const ARC_HALF_STROKE = 0.072;
const GAP_RAD = (40 * Math.PI) / 180;
const DOT_X = ARC_RADIUS;
const DOT_Y = 0;
const DOT_RADIUS = 0.078;

function samplePixel(nx, ny, aa) {
  // 1. Deep obsidian studio glass background (full-bleed for iOS squircle mask)
  const vGrad = clamp((ny + 1) * 0.5, 0, 1);
  let rgb = [
    24 - vGrad * 13, // #18191D -> #0B0C0E
    25 - vGrad * 13,
    29 - vGrad * 15,
  ];

  // Subtle top studio dome reflection (gives authentic Apple dark-icon depth)
  const topLight = Math.exp(-((nx * nx) * 0.85 + ((ny + 0.88) * (ny + 0.88)) * 1.4));
  rgb = blend(rgb, [84, 88, 100], topLight * 0.22);

  // Whisper-soft warm optical bounce near the vermilion chime dot
  const dotGlowDist = Math.hypot(nx - DOT_X, ny - DOT_Y);
  const dotGlow = Math.exp(-(dotGlowDist * dotGlowDist) * 10.0);
  rgb = blend(rgb, [255, 84, 48], dotGlow * 0.11);

  // 2. Whisper-subtle recessed inner optical glass pupil
  const r = Math.hypot(nx, ny);
  const innerGlass = 1 - smoothstep(0.235 - aa, 0.235 + aa, r);
  const innerSheen = clamp(1 - (ny + 0.235) / 0.47, 0, 1);
  rgb = blend(rgb, [255, 255, 255], innerGlass * (0.02 + innerSheen * 0.032));

  const innerHairline =
    (1 - smoothstep(0.238 - aa, 0.238 + aa, r)) *
    smoothstep(0.230 - aa, 0.230 + aa, r);
  rgb = blend(rgb, [255, 255, 255], innerHairline * (0.05 + innerSheen * 0.12));

  // 3. Soft contact shadow under the floating open-"C" ring
  const shadowArcDist = sdOpenCArc(nx, ny - 0.028, ARC_RADIUS, ARC_HALF_STROKE, GAP_RAD);
  const shadowArcAlpha = (1 - smoothstep(-0.015, 0.085, shadowArcDist)) * 0.45;
  rgb = blend(rgb, [0, 0, 0], shadowArcAlpha);

  // 4. Precision open-"C" ring (luminous satin platinum)
  const arcDist = sdOpenCArc(nx, ny, ARC_RADIUS, ARC_HALF_STROKE, GAP_RAD);
  const arcAlpha = 1 - smoothstep(-aa, aa, arcDist);
  if (arcAlpha > 0) {
    const t = clamp((ny + 0.54) / 1.08, 0, 1);
    let arcColor = [
      250 - t * 22, // #FAFAFC -> #E4E6EC
      250 - t * 20,
      252 - t * 16,
    ];
    const rim = smoothstep(-0.03, 0.0, arcDist) * clamp(-ny * 0.85 + 0.3, 0, 1);
    arcColor = blend(arcColor, [255, 255, 255], rim * 0.4);
    rgb = blend(rgb, arcColor, arcAlpha);
  }

  // 5. Soft shadow under the vermilion chime dot
  const shadowDotDist = Math.hypot(nx - DOT_X, ny - (DOT_Y + 0.024)) - DOT_RADIUS;
  const shadowDotAlpha = (1 - smoothstep(-0.012, 0.065, shadowDotDist)) * 0.42;
  rgb = blend(rgb, [0, 0, 0], shadowDotAlpha);

  // 6. Satin anodized vermilion chime dot (#FF5E3A -> #E33F1D)
  const dotDist = Math.hypot(nx - DOT_X, ny - DOT_Y) - DOT_RADIUS;
  const dotAlpha = 1 - smoothstep(-aa, aa, dotDist);
  if (dotAlpha > 0) {
    const dt = clamp((ny - (DOT_Y - DOT_RADIUS)) / (DOT_RADIUS * 2), 0, 1);
    let dotColor = [
      255 - dt * 24,
      94 - dt * 31,
      58 - dt * 29,
    ];
    // Hairline top edge specular lip (glass/anodized feel, never plastic ball)
    const dotRim = smoothstep(-0.018, 0.0, dotDist) * clamp((DOT_Y - ny) / DOT_RADIUS, 0, 1);
    dotColor = blend(dotColor, [255, 210, 196], dotRim * 0.35);
    rgb = blend(rgb, dotColor, dotAlpha);
  }

  return rgb;
}

function renderChimeIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.15 / size;
  // 2x2 subpixel supersampling for crisp edges at both 192px and 512px
  const offsets = [-0.25, 0.25];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;

      for (const oy of offsets) {
        for (const ox of offsets) {
          const nx = ((x + 0.5 + ox) / size) * 2 - 1;
          const ny = ((y + 0.5 + oy) / size) * 2 - 1;
          const [r, g, b] = samplePixel(nx, ny, aa);
          rAcc += r;
          gAcc += g;
          bAcc += b;
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(clamp(rAcc / 4, 0, 255));
      rgba[idx + 1] = Math.round(clamp(gAcc / 4, 0, 255));
      rgba[idx + 2] = Math.round(clamp(bAcc / 4, 0, 255));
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
