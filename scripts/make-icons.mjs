// Genera los iconos PNG de la PWA y el favicon (sin dependencias) con el logo de src/logo.js: la Z de metro roja con
// la línea azul (derecha) y la rosa (izquierda) saliendo de sus transbordos, sobre negro. Rasterizado con 4×4 muestras por píxel.
//   node scripts/make-icons.mjs
import fs from "node:fs";
import zlib from "node:zlib";
import { LOGO as L } from "../src/logo.js";

const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// Formas en coordenadas del logo (0-100), en orden de pintado.
const seg = (ax, ay, bx, by, w, col) => ({ col, inside: (x, y) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= w / 2; } });
const disc = (cx, cy, r, col) => ({ col, inside: (x, y) => Math.hypot(x - cx, y - cy) <= r });
const w = L.stroke, BLACK = [0, 0, 0], WHITE = [255, 255, 255];
const station = (cx, cy, r, fill) => [disc(cx, cy, r + 1.5, BLACK), disc(cx, cy, r - 1.5, fill)];
const SHAPES = [
  seg(L.left - L.greenOut, L.bottom + L.greenOut, L.right + L.greenOut, L.top - L.greenOut, w, hex(L.green)),
  seg(L.right, L.top, L.blueTo, L.top, w, hex(L.blue)),
  seg(L.pinkFrom, L.bottom, L.left, L.bottom, w, hex(L.pink)),
  seg(L.left, L.top, L.right, L.top, w, hex(L.red)), seg(L.right, L.top, L.left, L.bottom, w, hex(L.red)), seg(L.left, L.bottom, L.right, L.bottom, w, hex(L.red)),
  ...station(L.left, L.top, 5.5, WHITE), ...station(L.right, L.bottom, 5.5, WHITE),
  ...station(L.right, L.top, 6.5, hex(L.yellow)), ...station(L.left, L.bottom, 6.5, hex(L.yellow)),
];
const BG = hex("#0b0b0d");

function icon(size, scale) {
  const raw = Buffer.alloc((size * 4 + 1) * size), N = 4;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
        // del píxel a coordenadas del logo, centrado y escalado (scale < 1 deja margen: zona segura de «maskable»)
        const lx = 50 + (((x + (sx + 0.5) / N) / size) * 100 - 50) / scale, ly = 50 + (((y + (sy + 0.5) / N) / size) * 100 - 50) / scale;
        let col = BG;
        for (const s of SHAPES) if (s.inside(lx, ly)) col = s.col;
        acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = acc[0] / (N * N); raw[o + 1] = acc[1] / (N * N); raw[o + 2] = acc[2] / (N * N); raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
for (const [name, size, scale] of [["icon-192.png", 192, 0.92], ["icon-512.png", 512, 0.92], ["maskable-512.png", 512, 0.72], ["favicon-32.png", 32, 1]])
  fs.writeFileSync(`public/icons/${name}`, icon(size, scale));
console.log("iconos en public/icons/");
