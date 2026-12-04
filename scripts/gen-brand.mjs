// Membuat logo TapPay (badge gelap bercincin tipis + gelombang NFC putih) untuk splash
// screen dan ikon app. Bentuknya sama dengan LogoBadge/NfcGlyph di src/ui.tsx.
// Pakai: node scripts/gen-brand.mjs
import { writePng } from './png.mjs';

const SIZE = 1024;
const SS = 4; // supersampling 4x4 untuk tepi halus
const WHITE = [255, 255, 255];
const asset = (name) => new URL(`../assets/${name}`, import.meta.url);

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const BADGE = hex('#151518'); // = colors.badge
const RING_ALPHA = 0.22; // = colors.borderStrong (putih 22%)
// Latar ikon: hitam mengilap seperti assets/bg-glass.png (cahaya abu dari atas,
// kilau ungu/cyan di kanan atas, sedikit terang di kiri bawah).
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

/**
 * Warna (premultiplied RGBA, 0..1) pada titik (u, v) di kanvas 0..1.
 * opts.circleR: jari-jari badge (0 = tanpa badge)
 * opts.ring: tebal cincin badge relatif diameternya
 * opts.glyph: ukuran glyph relatif kanvas
 * opts.bg: 'transparent' | 'gradient'
 * opts.zoom: lihat gradientAt
 */
function sample(u, v, opts) {
  let r = 0, g = 0, b = 0, a = 0;
  const over = (col, alpha) => {
    r = col[0] * alpha + r * (1 - alpha);
    g = col[1] * alpha + g * (1 - alpha);
    b = col[2] * alpha + b * (1 - alpha);
    a = alpha + a * (1 - alpha);
  };
  const white = WHITE.map((c) => c / 255);
  if (opts.bg === 'gradient') over(gradientAt(u, v, opts.zoom ?? 1).map((c) => c / 255), 1);

  const cx = 0.5, cy = 0.5;
  const dx = u - cx, dy = v - cy;
  const d = Math.hypot(dx, dy);
  if (opts.circleR && d <= opts.circleR) {
    over(BADGE.map((c) => c / 255), 1);
    // Cincin putih transparan di tepi dalam (seperti border LogoBadge).
    if (d >= opts.circleR * (1 - 2 * opts.ring)) over(white, RING_ALPHA);
  }

  const G = opts.glyph;
  // Pusat glyph digeser 0.16G ke kiri supaya titik + busur terlihat di tengah
  // (sama dengan translateX di NfcGlyph).
  const gx = cx - 0.16 * G;
  const gdx = u - gx;
  const gd = Math.hypot(gdx, dy);
  // Titik: diameter 0.14G, 0.06G di kiri pusat glyph (seperti marginRight di NfcGlyph).
  if (Math.hypot(u - (gx - 0.06 * G), dy) <= 0.07 * G) over(white, 1);
  // Tiga busur seperempat lingkaran di sisi kanan (-45°..45°), tebal 0.06G.
  const sw = 0.06 * G;
  const angleOk = gdx > 0 && Math.abs(dy) <= gdx;
  [0.35, 0.62, 0.9].forEach((f, i) => {
    const outer = (f * G) / 2;
    if (angleOk && gd <= outer && gd >= outer - sw) over(white, 1 - i * 0.2);
  });
  return [r, g, b, a];
}

function render(name, opts) {
  // Gambar dengan latar penuh tidak butuh kanal alpha.
  const opaque = opts.bg === 'gradient';
  const ch = opaque ? 3 : 4;
  const px = Buffer.alloc(SIZE * SIZE * ch);
  const to8 = (val) => Math.max(0, Math.min(255, Math.round(val)));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const s = sample((x + (sx + 0.5) / SS) / SIZE, (y + (sy + 0.5) / SS) / SIZE, opts);
          r += s[0]; g += s[1]; b += s[2]; a += s[3];
        }
      }
      const n = SS * SS;
      r /= n; g /= n; b /= n; a /= n;
      const o = (y * SIZE + x) * ch;
      // premultiplied -> straight alpha. Latar gelap diberi dither +-1 supaya
      // gradasinya tidak bergaris (banding).
      const dz = () => (opaque ? (Math.random() - 0.5) * 2 : 0);
      px[o] = a ? to8((r / a) * 255 + dz()) : 0;
      px[o + 1] = a ? to8((g / a) * 255 + dz()) : 0;
      px[o + 2] = a ? to8((b / a) * 255 + dz()) : 0;
      if (!opaque) px[o + 3] = to8(a * 255);
    }
  }
  const bytes = writePng(asset(name), SIZE, SIZE, px, ch);
  console.log(`${name}: ${(bytes / 1024).toFixed(0)} KB`);
}

// Splash: badge memenuhi kanvas (transparan di luar), glyph = 0.44 x diameter,
// cincin 1.5/128 = sama persis dengan LogoBadge size 128 di layar intro.
render('splash-icon.png', { circleR: 0.5, ring: 1.5 / 128, glyph: 0.44, bg: 'transparent' });
// Ikon umum (iOS/web): latar hitam mengilap + badge. Cincin & glyph lebih tebal supaya
// tetap terlihat di ukuran kecil.
render('icon.png', { circleR: 0.34, ring: 0.025, glyph: 0.56 * 0.68, bg: 'gradient' });
// Android adaptive icon: foreground di dalam zona aman (lingkaran tengah ~61%);
// background hanya terlihat ~66% bagian tengahnya.
render('android-icon-foreground.png', { circleR: 0.27, ring: 0.025, glyph: 0.56 * 0.54, bg: 'transparent' });
render('android-icon-background.png', { circleR: 0, glyph: 0, bg: 'gradient', zoom: 0.66 });
// Ikon monokrom (themed icon Android 13+): hanya glyph, sistem yang mewarnai.
render('android-icon-monochrome.png', { circleR: 0, glyph: 0.4, bg: 'transparent' });
