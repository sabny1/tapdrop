/*
 * Background "portal": busur cahaya putih dengan pendar biru yang bergoyang pelan, di atas latar
 * hitam app. Ditulis sendiri (bukan salinan kode threeui): cincin dari jarak ke lingkaran yang
 * jari-jarinya digoyang noise di sepanjang keliling, lalu dipendarkan dengan exp dan di-tonemap.
 * File ini tanpa import supaya bisa dipakai juga oleh script pratinjau di Node.
 */

export const PORTAL_SKSL = `
uniform float2 uSize;     // ukuran layar, dp
uniform float uTime;      // detik
uniform float2 uCenter;   // pusat cincin, dp
uniform float uRadius;    // jari-jari cincin, dp
uniform float uGlow;      // 0..1, untuk fade in
uniform float uDpr;

const float3 BASE = float3(0.031, 0.031, 0.039);    // #08080A = colors.bg
const float3 CORE = float3(1.0, 1.0, 1.0);
const float3 FRINGE = float3(0.118, 0.227, 0.541);  // #1E3A8A

float hash(float2 p) {
  p = fract(p * float2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

// Value noise, -1..1.
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + float2(1.0, 0.0));
  float c = hash(i + float2(0.0, 1.0));
  float d = hash(i + float2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 2.0 - 1.0;
}

half4 main(float2 xy) {
  float unit = min(uSize.x, uSize.y);
  float2 q = (xy - uCenter) / unit;
  float r = length(q);
  float2 dir = q / max(r, 1e-4);
  float t = uTime;
  float R = uRadius / unit;

  // Jauh di luar cincin semua cahaya < 0.5/255 (wash = 0 untuk r >= 1.4, inti dan pendar sudah
  // habis), jadi hasilnya cukup BASE: lewati noise, atan dan exp. Di layout app ini kira-kira
  // separuh bawah layar; batasnya satu lingkaran, jadi percabangannya rapi di GPU.
  if (r > max(1.4, R * 1.11 + 0.7)) {
    return half4(BASE + (hash(xy * uDpr) - 0.5) / 255.0, 1.0);
  }

  // Goyangan jari-jari: noise yang diambil di sepanjang lingkaran (jadi tanpa sambungan) ditambah
  // gelombang pelan yang merambat mengelilingi cincin.
  float n1 = noise(dir * 1.7 + float2(t * 0.09, -t * 0.06));
  float n2 = noise(dir * 3.1 - float2(t * 0.05, t * 0.08) + 7.3);
  float wave = sin(atan(q.y, q.x) * 2.0 + t * 0.3);
  float rc = R * (1.0 + 0.03 * n1 + 0.01 * wave);
  float rf = R * (1.02 + 0.055 * n1 + 0.035 * n2);

  // Garis inti tipis yang terang, sedikit lebih redup/terang di beberapa bagian keliling.
  float bright = 0.75 + 0.25 * noise(dir * 1.3 + float2(t * 0.05, 3.1));
  float dc = abs(r - rc);
  float core = (1.6 * exp(-dc * 90.0) + 0.35 * exp(-dc * 22.0)) * bright;
  // Pendar biru lebar di luar inti, dan cahaya tipis yang memenuhi bagian dalam cincin.
  float fringe = exp(-abs(r - rf) * 9.0);
  float wash = smoothstep(1.4, 0.0, r) * 0.1 * (0.85 + 0.15 * sin(t * 0.5));

  float3 light = CORE * core + FRINGE * (fringe * 1.3 + wash);
  light = 1.0 - exp(-light * 1.4);
  float3 col = BASE + light * (1.0 - BASE) * 0.72 * uGlow;
  col += (hash(xy * uDpr) - 0.5) / 255.0;
  return half4(col, 1.0);
}
`;

// Catatan: plugin Worklets mengubah fungsi worklet jadi `const` yang menangkap worklet lain saat
// didefinisikan, jadi helper harus ditulis SEBELUM worklet yang memakainya.

function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}

/** Titik tengah logo di layar intro (dp dari atas). */
export function introLogoY(h: number) {
  'worklet';
  return h * 0.4;
}

/** Jari-jari cincin intro yang sedang tumbuh, relatif ukuran penuhnya: mulai pelan, melaju, lalu melambat. */
function ringEase(grow: number) {
  'worklet';
  return grow <= 0 ? 0 : grow >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * grow);
}

/** Terang cincin intro yang sedang tumbuh (grow 0..1): sudah menyala penuh sebelum separuh jalan. */
export function ringGlow(grow: number) {
  'worklet';
  const x = grow <= 0 ? 0 : grow >= 0.4 ? 1 : grow / 0.4;
  return x * x * (3 - 2 * x);
}

/**
 * Posisi cincin. k = 0: intro (cincin membingkai logo), k = 1: app (busur besar di atas layar).
 * grow < 1: cincin intro sedang tumbuh (grow naik rata terhadap waktu dari 0 ke 1), dari titik
 * (w/2, fromY) yang kecil sampai ukuran penuhnya di tengah logo. Semua dalam dp.
 */
export function portalLayout(k: number, w: number, h: number, grow = 1, fromY = 0) {
  'worklet';
  const e = ringEase(grow);
  const intro = { x: w / 2, y: mix(fromY, introLogoY(h), e), r: Math.min(w, h) * 0.43 * e };
  const app = { x: w * 0.5, y: -w * 0.55, r: w * 0.95 };
  return { x: mix(intro.x, app.x, k), y: mix(intro.y, app.y, k), r: mix(intro.r, app.r, k) };
}
