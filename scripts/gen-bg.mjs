// Membuat assets/bg-glass.png: latar gelap berkilau untuk gaya "dark glass".
// Cahaya abu lembut dari atas, pantulan ungu/cyan tipis di pojok kanan atas,
// dan sedikit terang di bawah. Tanpa dependency (lihat scripts/png.mjs).
// Pakai: node scripts/gen-bg.mjs
import { writePng } from './png.mjs';

const W = 270;
const H = 600;
const OUT = new URL('../assets/bg-glass.png', import.meta.url);

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const base = hex('#08080A');
// x, y, r relatif terhadap LEBAR gambar (y = 2.22 berarti dasar gambar); a = kekuatan warna.
const blobs = [
  { c: hex('#2E2E35'), x: 0.5, y: -0.2, r: 1.05, a: 0.95 }, // cahaya dari atas
  { c: hex('#5B44BC'), x: 1.06, y: 0.02, r: 0.34, a: 0.5 }, // kilau ungu
  { c: hex('#2B93AA'), x: 0.86, y: -0.1, r: 0.3, a: 0.4 }, // kilau cyan
  { c: hex('#1B1B21'), x: 0.05, y: 1.95, r: 0.9, a: 0.85 }, // terang tipis kiri bawah
  { c: hex('#131317'), x: 0.95, y: 2.2, r: 0.75, a: 0.7 },
];

export function colorAt(x, y, width) {
  let col = [...base];
  for (const b of blobs) {
    const dx = x - b.x * width;
    const dy = y - b.y * width;
    const rr = (b.r * width) ** 2;
    const wgt = b.a * Math.exp(-((dx * dx + dy * dy) / rr) * 2.2);
    col = col.map((v, i) => v * (1 - wgt) + b.c[i] * wgt);
  }
  return col;
}

const px = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const col = colorAt(x, y, W);
    for (let i = 0; i < 3; i++) {
      // Dither +-1: gradasi gelap sangat mudah bergaris (banding) tanpa ini.
      px[(y * W + x) * 3 + i] = Math.max(0, Math.min(255, Math.round(col[i] + (Math.random() - 0.5) * 2)));
    }
  }
}
const bytes = writePng(OUT, W, H, px, 3);
console.log(`bg-glass.png ${W}x${H}, ${(bytes / 1024).toFixed(0)} KB`);
