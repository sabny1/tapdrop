// Logo Tapdrop "Ripple": tetes padat + dua garis tetes konsentris (riak saat tetes jatuh,
// sekaligus gelombang tap). Script ini membuat semua aset gambarnya: ikon app, ikon Android
// (adaptive + monokrom), favicon, splash, logo di dalam app, dan SDF logo untuk efek
// glass reveal di layar intro (src/effects/GlassReveal.tsx).
// Pakai: node scripts/gen-brand.mjs
import { writePng } from './png.mjs';

const asset = (name) => new URL(`../assets/${name}`, import.meta.url);
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

/* ------------------------------------------------------------------ *
 * Bentuk logo, dalam satuan desain (kotak 180 x 180, y ke bawah)
 * ------------------------------------------------------------------ */

// Tetes: lingkaran jari-jari r berpusat di (CX, CY), ujungnya H*r di atas pusat. Sisi atasnya
// kurva Bezier kubik dari ujung ke (CX ± r, CY) yang menyambung tegak lurus dengan lingkaran.
const CX = 90;
const CY = 109;
const H = 2.1;
const LAYERS = [
  { r: 34, stroke: 4.5, opacity: 0.45 }, // garis luar
  { r: 24, stroke: 5, opacity: 0.75 }, // garis tengah
  { r: 14, stroke: 0, opacity: 1 }, // tetes padat
];
const MARK = hex('#F5F5F7'); // = colors.text

// Kotak batas logo (termasuk tebal garis luar).
const outer = LAYERS[0];
const BOUNDS = {
  x0: CX - outer.r - outer.stroke / 2,
  x1: CX + outer.r + outer.stroke / 2,
  y0: CY - H * outer.r - outer.stroke / 2,
  y1: CY + outer.r + outer.stroke / 2,
};
const LOGO_W = BOUNDS.x1 - BOUNDS.x0;
const LOGO_H = BOUNDS.y1 - BOUNDS.y0;
const LOGO_MX = (BOUNDS.x0 + BOUNDS.x1) / 2;
const LOGO_MY = (BOUNDS.y0 + BOUNDS.y1) / 2;

// Sisi kanan tetes satuan (r = 1, pusat di 0,0) dipecah jadi garis-garis pendek.
const SEG = 160;
const side = [];
for (let i = 0; i <= SEG; i++) {
  const t = i / SEG;
  const m = 1 - t;
  const b = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
  const px = [0, 0.3, 1, 1];
  const py = [-H, -(H - 0.65), -0.85, 0];
  side.push([b.reduce((s, w, k) => s + w * px[k], 0), b.reduce((s, w, k) => s + w * py[k], 0)]);
}

// Lebar setengah tetes satuan pada ketinggian y (-H..0). x dan y kurva sama-sama monoton.
function halfWidth(y) {
  let lo = 0;
  let hi = SEG;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (side[mid][1] <= y) lo = mid;
    else hi = mid;
  }
  const [x0, y0] = side[lo];
  const [x1, y1] = side[hi];
  return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0 || 1);
}

// Jarak bertanda ke tepi tetes satuan: negatif di dalam.
function sdUnitDrop(x, y) {
  x = Math.abs(x);
  let d2 = Infinity;
  for (let i = 0; i < SEG; i++) {
    const [ax, ay] = side[i];
    const [bx, by] = side[i + 1];
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    const dx = x - ax - ex * t;
    const dy = y - ay - ey * t;
    d2 = Math.min(d2, dx * dx + dy * dy);
  }
  let d = Math.sqrt(d2);
  const r = Math.hypot(x, y);
  if (y >= 0) d = Math.min(d, Math.abs(r - 1)); // setengah bawah: lingkaran
  const inside = y >= 0 ? r < 1 : y >= -H && x < halfWidth(y);
  return inside ? -d : d;
}

/** Jarak bertanda tiap lapisan logo di titik (x, y) satuan desain. */
function layerDistances(x, y) {
  return LAYERS.map(({ r, stroke }) => {
    const d = r * sdUnitDrop((x - CX) / r, (y - CY) / r);
    return stroke ? Math.abs(d) - stroke / 2 : d;
  });
}

/* ------------------------------------------------------------------ *
 * Latar ikon: hitam mengilap seperti assets/bg-glass.png
 * ------------------------------------------------------------------ */

const BASE = hex('#08080A');
const BLOBS = [
  { c: hex('#34343C'), x: 0.5, y: -0.18, r: 0.95, a: 0.95 },
  { c: hex('#5B44BC'), x: 1.0, y: 0.02, r: 0.42, a: 0.45 },
  { c: hex('#2B93AA'), x: 0.8, y: -0.08, r: 0.34, a: 0.35 },
  { c: hex('#1B1B21'), x: 0.1, y: 1.05, r: 0.7, a: 0.8 },
];

// zoom < 1: hanya bagian tengah gambar yang terlihat (adaptive icon dipotong launcher),
// jadi koordinat diregangkan supaya komposisinya sama dengan icon.png.
function gradientAt(u, v, zoom) {
  const uu = (u - 0.5) / zoom + 0.5;
  const vv = (v - 0.5) / zoom + 0.5;
  let col = [...BASE];
  for (const b of BLOBS) {
    const d2 = (uu - b.x) ** 2 + (vv - b.y) ** 2;
    const w = b.a * Math.exp(-(d2 / b.r ** 2) * 2.2);
    col = col.map((c, i) => c * (1 - w) + b.c[i] * w);
  }
  return col;
}

/* ------------------------------------------------------------------ *
 * Render
 * ------------------------------------------------------------------ */

/**
 * opts.size: ukuran kanvas (px)
 * opts.logo: tinggi logo relatif kanvas (0 = tanpa logo)
 * opts.bg: 'transparent' | 'gradient'
 * opts.zoom: lihat gradientAt
 */
function render(name, opts) {
  const { size } = opts;
  const opaque = opts.bg === 'gradient';
  const ch = opaque ? 3 : 4;
  const px = Buffer.alloc(size * size * ch);
  const unit = opts.logo ? LOGO_H / (opts.logo * size) : 0; // satuan desain per piksel
  const to8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      let col = opaque ? gradientAt(u, v, opts.zoom ?? 1) : [0, 0, 0];
      let alpha = opaque ? 1 : 0;
      if (opts.logo) {
        // Titik piksel dalam satuan desain, logo di tengah kanvas.
        const dx = LOGO_MX + (x + 0.5 - size / 2) * unit;
        const dy = LOGO_MY + (y + 0.5 - size / 2) * unit;
        const near =
          dx > BOUNDS.x0 - 2 * unit && dx < BOUNDS.x1 + 2 * unit && dy > BOUNDS.y0 - 2 * unit && dy < BOUNDS.y1 + 2 * unit;
        if (near) {
          // Cakupan tiap lapisan dari jarak bertanda (anti-alias 1 piksel).
          const cover = layerDistances(dx, dy).reduce(
            (s, d, i) => s + LAYERS[i].opacity * Math.max(0, Math.min(1, 0.5 - d / unit)),
            0,
          );
          const a = Math.min(1, cover);
          col = col.map((c, i) => c * (1 - a) + MARK[i] * a);
          alpha = alpha + a * (1 - alpha);
          if (!opaque && alpha) col = MARK; // straight alpha: warna logo, transparansi di alpha
        }
      }
      // Latar gelap diberi dither ±1 supaya gradasinya tidak bergaris (banding).
      const dz = () => (opaque ? (Math.random() - 0.5) * 2 : 0);
      const o = (y * size + x) * ch;
      px[o] = to8(col[0] + dz());
      px[o + 1] = to8(col[1] + dz());
      px[o + 2] = to8(col[2] + dz());
      if (!opaque) px[o + 3] = to8(alpha * 255);
    }
  }
  const bytes = writePng(asset(name), size, size, px, ch);
  console.log(`${name}: ${(bytes / 1024).toFixed(0)} KB`);
}

/**
 * SDF logo untuk shader glass reveal. Seperti versi web aslinya: sisi terpanjang logo mengisi
 * BOX bagian tekstur, di tengah. R = jarak bertanda (satuan tekstur 0..1, + di luar) yang
 * dipetakan dari [-RANGE, RANGE] ke 0..255; G = opasitas lapisan terdekat. Tanpa alpha supaya
 * nilainya tidak diubah premultiply saat di-decode.
 */
const SDF_TEX = 512;
const SDF_BOX = 0.75;
const SDF_RANGE = 0.08;
function renderSdf(name) {
  const size = SDF_TEX;
  const px = Buffer.alloc(size * size * 3);
  const texPerUnit = (SDF_BOX * size) / Math.max(LOGO_W, LOGO_H) / size; // satuan tekstur per satuan desain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = LOGO_MX + ((x + 0.5) / size - 0.5) / texPerUnit;
      const dy = LOGO_MY + ((y + 0.5) / size - 0.5) / texPerUnit;
      const ds = layerDistances(dx, dy);
      let best = 0;
      for (let i = 1; i < ds.length; i++) if (ds[i] < ds[best]) best = i;
      const d = ds[best] * texPerUnit;
      const o = (y * size + x) * 3;
      px[o] = Math.max(0, Math.min(255, Math.round((0.5 + d / (2 * SDF_RANGE)) * 255)));
      px[o + 1] = Math.round(LAYERS[best].opacity * 255);
      px[o + 2] = 0;
    }
  }
  const bytes = writePng(asset(name), size, size, px, 3);
  console.log(`${name}: ${(bytes / 1024).toFixed(0)} KB`);
}

// Ikon umum (iOS/web): latar hitam mengilap + logo, proporsinya sama dengan konsep yang dipilih.
render('icon.png', { size: 1024, logo: LOGO_H / 180, bg: 'gradient' });
// Android adaptive icon: hanya 72/108 bagian tengah yang terlihat, jadi logo diperkecil ke
// proporsi yang sama dengan icon.png di bagian yang terlihat (tetap di dalam zona aman).
render('android-icon-foreground.png', { size: 1024, logo: (LOGO_H / 180) * (72 / 108), bg: 'transparent' });
render('android-icon-background.png', { size: 1024, bg: 'gradient', zoom: 0.66 });
// Ikon monokrom (themed icon Android 13+): logo saja, sistem yang mewarnai.
render('android-icon-monochrome.png', { size: 1024, logo: (LOGO_H / 180) * (72 / 108), bg: 'transparent' });
render('favicon.png', { size: 48, logo: LOGO_H / 180, bg: 'gradient' });
// Logo di dalam app (LogoBadge): kotak transparan, logo hampir setinggi kotak.
render('logo-mark.png', { size: 512, logo: 0.92, bg: 'transparent' });
// Splash native sengaja kosong (hanya warna latar): intro langsung memulai glass reveal dari
// layar gelap, jadi tidak ada logo yang hilang lalu muncul lagi.
render('splash-icon.png', { size: 64, bg: 'transparent' });
renderSdf('logo-sdf.png');
