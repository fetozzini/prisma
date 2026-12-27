import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const svgStandard = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1a212e"/>
      <stop offset="100%" stop-color="#0f131a"/>
    </linearGradient>
    <linearGradient id="cyan" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38d9f5"/>
      <stop offset="100%" stop-color="#06a5c7"/>
    </linearGradient>
    <linearGradient id="emerald" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#34e0a1"/>
      <stop offset="100%" stop-color="#0ca672"/>
    </linearGradient>
    <linearGradient id="amber" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#e08606"/>
    </linearGradient>
    <linearGradient id="coral" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fb7185"/>
      <stop offset="100%" stop-color="#e13756"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" rx="112" fill="url(#bg)"/>
  <rect x="18" y="18" width="476" height="476" rx="96" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>
  <!-- Top Left: Cyan -->
  <rect x="92" y="92" width="152" height="152" rx="30" fill="url(#cyan)"/>
  <rect x="110" y="106" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
  <!-- Top Right: Emerald -->
  <rect x="268" y="92" width="152" height="152" rx="30" fill="url(#emerald)"/>
  <rect x="286" y="106" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
  <!-- Bottom Left: Amber -->
  <rect x="92" y="268" width="152" height="152" rx="30" fill="url(#amber)"/>
  <rect x="110" y="282" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
  <!-- Bottom Right: Coral -->
  <rect x="268" y="268" width="152" height="152" rx="30" fill="url(#coral)"/>
  <rect x="286" y="282" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
  <!-- Subtle center diamond prism facet -->
  <polygon points="256,222 290,256 256,290 222,256" fill="#121720"/>
  <polygon points="256,232 280,256 256,280 232,256" fill="#f8fafc" opacity="0.92"/>
</svg>
`;

const svgMaskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1a212e"/>
      <stop offset="100%" stop-color="#0f131a"/>
    </linearGradient>
    <linearGradient id="cyan" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38d9f5"/>
      <stop offset="100%" stop-color="#06a5c7"/>
    </linearGradient>
    <linearGradient id="emerald" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#34e0a1"/>
      <stop offset="100%" stop-color="#0ca672"/>
    </linearGradient>
    <linearGradient id="amber" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#e08606"/>
    </linearGradient>
    <linearGradient id="coral" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fb7185"/>
      <stop offset="100%" stop-color="#e13756"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(51.2,51.2) scale(0.8)">
    <rect x="92" y="92" width="152" height="152" rx="30" fill="url(#cyan)"/>
    <rect x="110" y="106" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
    <rect x="268" y="92" width="152" height="152" rx="30" fill="url(#emerald)"/>
    <rect x="286" y="106" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
    <rect x="92" y="268" width="152" height="152" rx="30" fill="url(#amber)"/>
    <rect x="110" y="282" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
    <rect x="268" y="268" width="152" height="152" rx="30" fill="url(#coral)"/>
    <rect x="286" y="282" width="116" height="36" rx="16" fill="rgba(255,255,255,0.28)"/>
    <polygon points="256,222 290,256 256,290 222,256" fill="#121720"/>
    <polygon points="256,232 280,256 256,280 232,256" fill="#f8fafc" opacity="0.92"/>
  </g>
</svg>
`;

fs.writeFileSync(path.join(PUBLIC_DIR, 'icon.svg'), svgStandard, 'utf8');
fs.writeFileSync(path.join(PUBLIC_DIR, 'icon-maskable.svg'), svgMaskable, 'utf8');

// Pure-Node PNG encoder with CRC32
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, y * stride + stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function blendPixel(buf, idx, r, g, b, a) {
  const srcA = clamp01(a);
  if (srcA <= 0) return;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const dr = buf[idx];
  const dg = buf[idx + 1];
  const db = buf[idx + 2];
  buf[idx] = Math.round((r * srcA + dr * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + dg * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + db * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = size / 512;

  const tiles = [
    { x: 92, y: 92, c0: [56, 217, 245], c1: [6, 165, 199] }, // Cyan
    { x: 268, y: 92, c0: [52, 224, 161], c1: [12, 166, 114] }, // Emerald
    { x: 92, y: 268, c0: [251, 191, 36], c1: [224, 134, 6] }, // Amber
    { x: 268, y: 268, c0: [251, 113, 133], c1: [225, 55, 86] }, // Coral
  ];

  const aa = 1.2 / scale;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const sx = (px + 0.5) / scale;
      const sy = (py + 0.5) / scale;

      // Background rounded rect (or full bleed for maskable)
      const bgDist = maskable ? -10 : sdRoundedRect(sx, sy, 256, 256, 256, 256, 112);
      const bgAlpha = clamp01(0.5 - bgDist / aa);
      if (bgAlpha > 0) {
        const t = clamp01((sx + sy) / 1024);
        const br = lerp(26, 15, t);
        const bg = lerp(33, 19, t);
        const bb = lerp(46, 26, t);
        blendPixel(rgba, idx, br, bg, bb, bgAlpha);
      }

      // Subtle inner border for non-maskable
      if (!maskable) {
        const borderDist = Math.abs(sdRoundedRect(sx, sy, 256, 256, 238, 238, 96)) - 2;
        const borderAlpha = clamp01(0.5 - borderDist / aa) * 0.09;
        blendPixel(rgba, idx, 255, 255, 255, borderAlpha);
      }

      // Transform into motif coordinates (0.8x centered for maskable)
      const mx = maskable ? (sx - 256) / 0.8 + 256 : sx;
      const my = maskable ? (sy - 256) / 0.8 + 256 : sy;

      for (const tile of tiles) {
        const cx = tile.x + 76;
        const cy = tile.y + 76;
        const d = sdRoundedRect(mx, my, cx, cy, 76, 76, 30);
        const a = clamp01(0.5 - d / aa);
        if (a > 0) {
          const gt = clamp01((my - tile.y) / 152);
          const tr = lerp(tile.c0[0], tile.c1[0], gt);
          const tg = lerp(tile.c0[1], tile.c1[1], gt);
          const tb = lerp(tile.c0[2], tile.c1[2], gt);
          blendPixel(rgba, idx, tr, tg, tb, a);

          // Glossy bevel highlight bar at top
          const hd = sdRoundedRect(mx, my, cx, tile.y + 32, 58, 18, 16);
          const ha = clamp01(0.5 - hd / aa) * 0.28 * a;
          blendPixel(rgba, idx, 255, 255, 255, ha);

          // Bottom shade rim
          if (my > tile.y + 124) {
            const st = clamp01((my - (tile.y + 124)) / 28) * 0.16 * a;
            blendPixel(rgba, idx, 0, 0, 0, st);
          }
        }
      }

      // Center diamond prism facet
      const manhattan = Math.abs(mx - 256) + Math.abs(my - 256);
      const outerDiamond = manhattan - 34;
      const outerAlpha = clamp01(0.5 - outerDiamond / aa);
      if (outerAlpha > 0) {
        blendPixel(rgba, idx, 18, 23, 32, outerAlpha);
      }
      const innerDiamond = manhattan - 24;
      const innerAlpha = clamp01(0.5 - innerDiamond / aa) * 0.92;
      if (innerAlpha > 0) {
        blendPixel(rgba, idx, 248, 250, 252, innerAlpha);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const outputs = [
  { name: 'pwa-192x192.png', size: 192, maskable: false },
  { name: 'pwa-512x512.png', size: 512, maskable: false },
  { name: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const out of outputs) {
  const buf = renderIcon(out.size, out.maskable);
  fs.writeFileSync(path.join(PUBLIC_DIR, out.name), buf);
  console.log(`Generated public/${out.name} (${buf.length} bytes)`);
}
console.log('Generated public/icon.svg and public/icon-maskable.svg');
