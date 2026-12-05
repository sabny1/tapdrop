/*
 * Efek "glass reveal" untuk layar intro: logo muncul di dalam tetes kaca yang membesar, menyebar
 * jadi tile ikon, tepinya membiaskan logo jadi warna pelangi, lalu kacanya lepas dan tinggal logo.
 *
 * Shader dan timeline pegasnya di-port dari glass-icon-reveal karya zanwei (lisensi MIT,
 * https://github.com/zanwei/glass-icon-reveal, lewat komponen 21st.dev). Penyesuaian untuk Skia:
 * - SkSL tidak punya dFdx/dFdy, jadi jejak satu piksel setelah pembiasan dihitung dari titik tetangga.
 * - SDF logo dibaca dari tekstur (assets/logo-sdf.png, dibuat scripts/gen-brand.mjs); kanal G berisi
 *   opasitas lapisan logo sehingga garis luar/tengah tetap redup seperti di ikon.
 * - Hanya tampilan gelap, dan keluarannya premultiplied transparan supaya background portal di
 *   belakangnya tetap terlihat.
 * File ini sengaja tanpa import supaya bisa dipakai juga oleh script pratinjau di Node.
 */

/** Sama dengan SDF_TEX / SDF_BOX / SDF_RANGE di scripts/gen-brand.mjs. */
const SDF_TEX = 512;
const SDF_BOX = 0.75;
const SDF_RANGE = 0.08;

/** Jumlah sampel panjang gelombang per piksel di tepi kaca (aslinya 20; dikurangi demi GPU HP). */
const SAMPLES = 12;

export const GLASS_SKSL = `
uniform shader uLogo;      // R = jarak bertanda (satuan tekstur, + di luar), G = opasitas lapisan
uniform float uTexSize;
uniform float uSdfRange;
uniform float uBoxFrac;

uniform float2 uCenter;    // dp
uniform float uTile;       // ukuran tile, dp
uniform float uDpr;        // piksel per dp

uniform float uPlateScale;
uniform float uShapeN;
uniform float uCornerN;
uniform float uOptics;
uniform float uPlateAlpha;
uniform float uLogoHalf;
uniform float2 uLogoOff;
uniform float uBold;
uniform float uBlur;
uniform float uFrost;
uniform float uDome;
uniform float uDrop;
uniform float uPinch;
uniform float uTilt;
uniform float uRim;
uniform float uHalo;
uniform float uGhost;
uniform float uRipR;
uniform float uRipA;
uniform float uBare;
uniform float uReach;
uniform float uCornerPull;
uniform float uStreak;
uniform float uWiden;
uniform float uSlab;
uniform float uEtaSpread;
uniform float uFocus;
uniform float uFocusK;
uniform float uFocusSplit;
uniform float uRimLine;
uniform float uCornerOn;
uniform float uDissolve;
uniform float uGlow;
uniform float uFaceDisp;
uniform float uVivid;
uniform float uDisp;
uniform float uDouble;
uniform float uBevelW;
uniform float uSpec;
uniform float uKeep;
uniform float uSheen;
uniform float uSweep;
uniform float uLightAng;
uniform float3 uPlateCol;
uniform float3 uLogoCol;

float2 rot(float2 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return float2(c * v.x - s * v.y, s * v.x + c * v.y);
}

// Cakupan logo (0..1, sudah dikali opasitas lapisannya) di titik q (satuan plate, y ke atas).
// aa: jejak satu piksel layar di q, satuan plate.
float logoAt(float2 q, float blur, float aa) {
  float L = uLogoHalf;
  float k = 0.5 * uBoxFrac / L;
  float2 uv = float2(0.5 + (q.x - uLogoOff.x) * k, 0.5 - (q.y - uLogoOff.y) * k);
  float d = uSdfRange;
  float op = 0.0;
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    half4 t = uLogo.eval(uv * uTexSize);
    d = (float(t.r) - 0.5) * 2.0 * uSdfRange;
    op = float(t.g);
  }
  d = d / k;
  float w = 0.75 * aa + blur;
  return (1.0 - smoothstep(-w, w, d - uBold * L)) * op;
}

// Medan superellipse. Mengembalikan jarak bertanda (satuan plate, - di dalam); g = 1 di tepi.
float shape(float2 p, float scale, float n, out float2 nOut, out float g, out float2 dg) {
  float2 pp = p / scale;
  float2 a = max(abs(pp), float2(1e-6));
  g = pow(pow(a.x, n) + pow(a.y, n), 1.0 / n);
  dg = sign(pp) * pow(a, float2(n - 1.0)) * pow(max(g, 1e-6), 1.0 - n);
  float dgl = max(length(dg), 1e-6);
  nOut = dg / dgl;
  return (g - 1.0) / dgl * scale;
}

// Jari-jari kelengkungan kontur bentuk yang melewati p (satuan plate).
float contourRadius(float2 p, float scale, float n) {
  float2 a = max(abs(p / scale), float2(1e-4));
  float2 a1 = pow(a, float2(n - 1.0));
  float2 a2 = pow(a, float2(n - 2.0));
  float k = (n - 1.0) * (a2.x * a1.y * a1.y + a2.y * a1.x * a1.x) / pow(max(dot(a1, a1), 1e-20), 1.5);
  return scale / max(k, 1e-3);
}

// Ke mana kaca di x = s / bwF melintasi tepinya "melihat": pelat setebal uSlab di atas logo dengan
// tepi seperempat lingkaran. Garis pandang lurus dibelokkan hukum Snell ke dalam.
float2 refractSample(float x, float bwF, float eta, float R, float2 dirOut, float2 p, float dome, float offMul) {
  float u = clamp(1.0 - x, 0.0, 0.995);
  float th = asin(u);
  float thr = asin(u / eta);
  float z = uSlab + bwF * sqrt(1.0 - u * u);
  float off = offMul * z * tan(th - thr);
  off = off / (1.0 + off / (6.0 * max(R, 1e-4)));
  return p - (dirOut * off + p * dome) * uOptics;
}

// Titik yang dilihat garis pandang tengah di p (pengganti dFdx/dFdy untuk jejak piksel).
float2 sightAt(float2 p) {
  float2 nOut;
  float g;
  float2 dg;
  float sd = shape(p, uPlateScale, uShapeN, nOut, g, dg);
  float R = contourRadius(p, uPlateScale, uShapeN);
  float2 pq = p * p;
  float diag = 4.0 * pq.x * pq.y / max((pq.x + pq.y) * (pq.x + pq.y), 1e-6);
  float tilt = mix(1.0 - uTilt, 1.0, smoothstep(-0.02, 0.02, p.x * p.y));
  float pinchPart = uPinch * min(g * g, 1.0) * diag * diag * tilt;
  float dome = uDome * (1.0 - min(g * g, 1.0)) + pinchPart;
  float2 dirMix = mix(nOut, p / max(length(p), 1e-4), 0.2);
    float2 dirOut = dirMix / max(length(dirMix), 1e-6);
  float cornerness = max(smoothstep(0.1, 0.9, 4.0 * nOut.x * nOut.x * nOut.y * nOut.y), smoothstep(0.15, 0.75, diag));
  float offMul = 1.0 + 0.4 * max(uCornerPull - 1.0, 0.0) * tilt * cornerness * uCornerOn;
  float bwF = max(uReach, 0.004) * (1.0 + uWiden * tilt * cornerness * uCornerOn);
  float xf = clamp(-sd / bwF, 0.0, 1.0);
  return refractSample(xf, bwF, 1.5, R, dirOut, p, dome, offMul);
}

float bump(float x, float c, float w) { float d = (x - c) / w; return exp(-0.5 * d * d); }
// Spektrum tampak, merah (0) sampai ungu (1).
float3 spectrum(float x) {
  return float3(bump(x, 0.34, 0.2) + 0.08 * bump(x, 0.93, 0.05), bump(x, 0.58, 0.1), bump(x, 0.8, 0.11));
}

float hash(float2 p) { return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453); }

half4 main(float2 xy) {
  float px = 2.0 / (uTile * uDpr);
  float2 p = float2(xy.x - uCenter.x, uCenter.y - xy.y) * (2.0 / uTile);

  // Logo tanpa kaca (akhir animasi), premultiplied.
  float bare = logoAt(p, uBlur, px) * uBare;
  float4 plain = float4(uLogoCol * bare, bare);

  float2 nOut;
  float g;
  float2 dg;
  float sd = shape(p, uPlateScale, uShapeN, nOut, g, dg);
  float s = -sd;
  float bw = max(uBevelW, 0.004) * uPlateScale;
  float x = clamp(s / bw, 0.0, 1.0);

  // Latar (hitam = transparan): bayangan antisipasi, riak, dan halo, sebagai cahaya.
  float3 bg = float3(0.0);
  if (uGhost > 0.001) {
    float2 gn;
    float gg;
    float2 gdg;
    float gsd = shape(p, 1.0, uCornerN, gn, gg, gdg);
    bg += uGhost * 0.12 * 0.06 * (1.0 - smoothstep(-0.16, 0.14, gsd));
  }
  float outside = max(sd, 0.0);
  if (uRipA > 0.001) {
    float d0 = (uRipR - 1.0) * uPlateScale;
    float rx = (sd - d0) / 0.022;
    float ring = exp(-rx * rx);
    bg += uRipA * ring * (0.04 * (0.55 + 0.45 * dot(nOut, normalize(float2(-0.5, 0.8))))) * 0.5;
  }
  float3 haloCol = float3(0.62, 0.69, 0.80);
  bg = mix(bg, haloCol, clamp(uHalo * (0.30 * exp(-outside / (0.025 * uPlateScale)) + 0.07 * exp(-outside / (0.12 * uPlateScale))), 0.0, 1.0) * step(0.0, sd));
  float4 col = float4(bg, clamp(max(bg.r, max(bg.g, bg.b)), 0.0, 1.0));

  float soft = px + uBlur * 0.8 + 0.06 * uDissolve * (1.0 - uKeep) * uPlateScale;
  if (sd < soft) {
    float R = contourRadius(p, uPlateScale, uShapeN);
    float2 pq = p * p;
    float diag = 4.0 * pq.x * pq.y / max((pq.x + pq.y) * (pq.x + pq.y), 1e-6);
    float tilt = mix(1.0 - uTilt, 1.0, smoothstep(-0.02, 0.02, p.x * p.y));
    float pinchPart = uPinch * min(g * g, 1.0) * diag * diag * tilt;
    float dome = uDome * (1.0 - min(g * g, 1.0)) + pinchPart;
    float2 dirMix = mix(nOut, p / max(length(p), 1e-4), 0.2);
    float2 dirOut = dirMix / max(length(dirMix), 1e-6);
    // Sudut membulat melengkung dua arah, jadi menarik isi dari lebih dalam daripada sisi.
    float cornerness = max(smoothstep(0.1, 0.9, 4.0 * nOut.x * nOut.x * nOut.y * nOut.y), smoothstep(0.15, 0.75, diag));
    float offMul = 1.0 + 0.4 * max(uCornerPull - 1.0, 0.0) * tilt * cornerness * uCornerOn;
    // Di sekitar sudut semua garis pandang bertemu di satu fokus sedikit ke dalam di diagonal.
    float2 focus = sign(p) * (pow(0.5, 1.0 / uShapeN) - uFocus * 0.70710678) * uPlateScale;
    float focusW = tilt * cornerness * uOptics * uCornerOn;
    float bwF = max(uReach, 0.004) * (1.0 + uWiden * tilt * cornerness * uCornerOn);
    float xf = clamp(s / bwF, 0.0, 1.0);
    float2 qc = refractSample(xf, bwF, 1.5, R, dirOut, p, dome, offMul);
    float2 qx = sightAt(p + float2(px, 0.0));
    float2 qy = sightAt(p + float2(0.0, px));
    float foot = max(max(length(qx - qc), length(qy - qc)), 0.25 * px);

    // Permukaan untuk pencahayaan: seperempat superellipse, datar ke muka dan curam di tepi.
    float y1 = 1.0 - x;
    const float K = 2.6;
    float base1 = max(1.0 - pow(y1, K), 1e-4);
    float db = min(pow(y1, K - 1.0) * pow(base1, 1.0 / K - 1.0), 25.0);
    // Undakan kedua yang lebih rendah tepat di dalam yang pertama memberi garis tipis di dalam.
    float s1 = bw * 0.62;
    float w2 = bw * 0.22;
    float t2 = clamp((s - s1) / w2, -1.0, 1.0);
    float dh2 = uDouble * bw * 0.16;
    float dd = dh2 * 0.5 * cos(t2 * 1.5707963) * 1.5707963 / w2 * step(abs(t2), 0.999);
    float2 gDome = -uDome * 2.0 * g * dg * step(g, 1.0);
    float2 grad = -(db + dd) * nOut + gDome;

    float3 back = uPlateCol;
    float3 liftG = back + float3(0.06);
    float rblur = uBlur + 0.05 * length(qc - p) + min(uGlow * uOptics * (1.0 - xf) * foot / px, 0.04);

    // Tiap panjang gelombang dibiaskan dengan indeksnya sendiri, jadi yang ditarik tepi kaca
    // terurai jadi warna sementara muka kaca tetap tajam. Di sudut, sampel juga dioles ke tepi.
    float cornerW = smoothstep(0.1, 0.9, 4.0 * nOut.x * nOut.x * nOut.y * nOut.y);
    float streak = 0.35 * uStreak * bw * mix(0.15, 1.0, cornerW) * pow(1.0 - xf, 1.5) * uOptics;
    float2 tangent = float2(-nOut.y, nOut.x);
    float3 acc = float3(0.0);
    float3 wsum = float3(0.0);
    for (int i = 0; i < ${SAMPLES}; i++) {
      float lam = (float(i) + 0.5) / ${SAMPLES}.0;
      float c = uDisp * (1.0 - 2.0 * lam);
      float2 along = tangent * (streak * 2.0 * (fract(float(i) * 0.618034 + 0.31) - 0.5));
      float cf = uDisp * (1.0 - 2.0 * lam) * (lam > 0.5 ? 1.0 : 0.5);
      float2 sp = refractSample(xf, bwF, 1.5 + uEtaSpread * c, R, dirOut, p + along, dome + pinchPart * 0.3 * c, offMul);
      float2 focusL = focus - sign(p) * (0.70710678 * uFocusSplit * c * uPlateScale);
      float wFocus = pow(1.0 - xf, uFocusK) * smoothstep(0.0, uRimLine * (1.0 + 0.6 * c), xf);
      sp = mix(sp, mix(p + along, focusL, wFocus), focusW);
      float faceOnly = smoothstep(0.7, 1.0, xf) * uOptics;
      sp *= 1.0 + uFaceDisp * cf * faceOnly;
      float la = logoAt(sp, rblur + 0.12 * streak + uFaceDisp * 0.5 * max(c, 0.0) * faceOnly, foot);
      float3 w = spectrum(lam);
      acc += mix(back, uLogoCol, la) * w;
      wsum += w;
    }
    float3 trans = acc / wsum;
    float tl = dot(trans, float3(0.2126, 0.7152, 0.0722));
    trans = clamp(tl + (trans - tl) * (1.0 + uVivid * uOptics), 0.0, 1.0);
    // Tetes yang masih muda tampak susu; kabutnya hanya menerangkan.
    float hazeLum = dot(trans, float3(0.2126, 0.7152, 0.0722));
    float hazeGate = 1.0 - smoothstep(0.25, 0.75, hazeLum);
    trans = mix(trans, liftG, uFrost * 0.45 * hazeGate);

    float glassAmt = pow(1.0 - uDissolve, 1.5);
    float lit = uSpec * glassAmt;
    float3 rimCol = float3(0.80, 0.87, 0.97);

    // Cahaya tepi dingin yang menguat ke tepi curam, plus kilau kecil.
    float3 Nl = normalize(float3(-grad, 1.0));
    float edge = 1.0 - Nl.z;
    float2 ldir = rot(normalize(float2(-0.62, 0.78)), uLightAng);
    float side = dot(nOut, ldir);
    float fres = pow(edge, 1.5);
    float3 rim = rimCol * fres * (0.35 + 0.65 * max(side, -side * 0.8)) * uRim * 0.65;
    float3 Hv = normalize(normalize(float3(-0.45, 0.6, 0.66)) + float3(0.0, 0.0, 1.0));
    float spc = pow(max(dot(Nl, Hv), 0.0), 140.0) * 0.8 * smoothstep(0.0, 0.25, y1);
    float3 glass = trans * (1.0 - 0.25 * fres) + (rim + float3(spc)) * lit;
    glass = mix(glass, rimCol, uDrop * 0.4 * uSpec * (1.0 - smoothstep(0.0, 0.1 * uPlateScale, s)));

    // Selama kaca memegang logo, pita cahaya lembut melintasi muka kaca, paling terang dekat tepi.
    float sweepD = dot(p / uPlateScale, normalize(float2(0.8, 0.6))) - uSweep;
    float sheen = uSheen * glassAmt * exp(-sweepD * sweepD / 0.03) * (0.55 + 0.45 * (1.0 - x));
    glass = mix(glass, float3(1.0), sheen * 0.22);

    float cov = clamp(0.5 - sd / soft, 0.0, 1.0);
    col = mix(col, float4(glass, 1.0), cov);
  }

  float4 outc = mix(plain, col, uPlateAlpha);
  outc.rgb += (hash(xy * uDpr) - 0.5) / 255.0 * outc.a;
  return half4(outc);
}
`;

/* ------------------------------------------------------------------ *
 * Timeline pegas (dihitung tiap frame di UI thread)
 * ------------------------------------------------------------------ */

/** Tampilan "dark" versi asli, disesuaikan untuk logo Tapdrop. */
export const GLASS = {
  logoScale: 0.62,
  finalScale: 1,
  keepPlate: false,
  opticalDepth: 0.75,
  dispersion: 1.3,
  colorBleed: 0.8,
  doubleBevel: 1,
  bevelWidth: 0.22,
  corner: 5,
  cornerPull: 1.4,
  cornerWidth: 1.2,
  cornerFocus: 0.4,
  edgeSmear: 1.2,
  stretch: 0,
  tilt: 0,
  bulge: 1,
  specular: 1,
  halo: 1,
  ripple: 0.5,
  bounce: 0,
  response: 0.42,
  startSize: 0.2,
  startZoom: 1.6,
  /** Detik logo meluncur keluar dari perbesaran tetes. */
  glide: 2.0,
  /** Detik logo berada di dalam kaca. */
  present: 2.1,
  drift: 0.05,
  swell: 0.5,
  focus: 1,
  sheen: 1,
  lightTurn: 0.9,
  plateColor: [5 / 255, 7 / 255, 11 / 255],
  logoColor: [245 / 255, 245 / 255, 247 / 255],
};

/** Dari kaca melepas logo sampai semuanya diam, detik. */
const TAIL = 1.1;
/** Lama seluruh animasi glass reveal, detik. */
export const GLASS_END = GLASS.present + TAIL;

function clamp01(x: number) {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}
function smooth(a: number, b: number, x: number) {
  'worklet';
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function smoother(a: number, b: number, x: number) {
  'worklet';
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// Respons pegas yang dilepas di t = 0, dari 0 menuju 1 (damping 1 = tanpa memantul,
// response = periode pegas tanpa redaman, detik).
function spring(t: number, response: number, damping: number) {
  'worklet';
  if (t <= 0) return 0;
  const w = (2 * Math.PI) / response;
  if (damping >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + ((damping * w) / wd) * Math.sin(wd * t));
}

function timeToReach(level: number, response: number, damping: number) {
  let lo = 0;
  let hi = 3;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (spring(mid, response, damping) < level) lo = mid;
    else hi = mid;
  }
  return hi;
}

const DAMPING = 1 - GLASS.bounce;
/** Tetes mendarat (riak dilepas) dan menyebar jadi tile. */
const LAND = timeToReach(0.85, GLASS.response, DAMPING) - 0.01;
const MORPH = timeToReach(0.92, GLASS.response, DAMPING) - 0.01;

/**
 * Semua gerakan ada di sini; shader hanya menerima angka hasilnya. Tetes tumbuh dengan satu pegas,
 * berubah dari lingkaran ke squircle saat mendarat, logo meluncur keluar dari perbesarannya dan
 * kaca memegangnya sementara pita cahaya lewat. Lalu kaca melepasnya dan tinggal logo.
 * @param T detik sejak mulai
 * @param size sisi kanvas persegi (dp); tile ada di tengahnya
 * @param tile ukuran tile (dp)
 * @param dpr piksel per dp
 */
export function glassUniforms(T: number, size: number, tile: number, dpr: number) {
  'worklet';
  const P = GLASS;
  const tx = P.present;
  const keep = P.keepPlate ? 1 : 0;
  const grow = spring(T + 0.01, P.response, DAMPING);
  const morph = spring(T - MORPH, 0.4, 1);
  const drop = 1 - smooth(0.05, 1, morph);
  const appear = smooth(0, 0.08, T);
  const drift = P.drift * spring(T - 0.3, 2.2, 1);
  // Seperempat zoom ikut tetes yang mendarat, sisanya meluncur pelan supaya logo tertahan besar di
  // tepi kaca, tempat pembiasannya paling kuat.
  const zoomIn = 0.25 * spring(T, 0.7, 1) + 0.75 * smoother(0, P.glide, T);
  const settle = spring(T - 0.5, 2.4, 1);
  const exit = spring(T - tx, 0.95, 1);
  const release = spring(T - tx - 0.05, 0.65, 1);
  const view = (1 + (P.startZoom - 1) * (1 - zoomIn)) * (1 - 0.045 * settle) * mix(1, P.finalScale, exit);
  const bandW = mix(P.bevelWidth, Math.max(P.bevelWidth, 0.4), drop);
  const plateScale = mix(P.startSize, 1, grow) * (1 + drift) * (1 + 0.14 * release * (1 - keep)) * (1 - keep * 0.03 * release);
  return {
    uTexSize: SDF_TEX,
    uSdfRange: SDF_RANGE,
    uBoxFrac: SDF_BOX,
    uCenter: [size / 2, size / 2],
    uTile: tile,
    uDpr: dpr,
    uPlateScale: plateScale,
    uShapeN: mix(2, P.corner, morph),
    uCornerN: P.corner,
    uOptics: 1 - smooth(0.55, 1, release),
    uPlateAlpha: keep ? appear : appear * (1 - smooth(0.45, 1, release)),
    uLogoHalf: P.logoScale * view,
    uLogoOff: [0, 0],
    uBold: P.swell * 0.03 * (1 - zoomIn),
    uBlur: P.focus * 0.05 * (1 - smooth(0.3, 0.95, grow)),
    uFrost: P.focus * (1 - smooth(0.5, 0.95, grow)),
    uDome: 0.15 * P.bulge * (1 - smooth(0.4, 0.95, grow)),
    uDrop: drop,
    uPinch: 0.38 * P.stretch * smooth(0.1, 0.9, morph) * smooth(0.75, 0.97, zoomIn),
    uTilt: P.tilt,
    uRim: 1 + 0.8 * drop,
    uHalo: P.halo * (0.5 + 0.5 * drop) * (1 - keep * release),
    uGhost: smooth(0, 0.03, T) * (1 - smooth(0.04, 0.08, T)),
    uRipR: 1 + 0.9 * Math.max(0, T - LAND),
    uRipA: P.ripple * smooth(LAND, LAND + 0.06, T) * Math.exp(-Math.max(0, T - LAND) / 0.6),
    uBare: (1 - keep) * smooth(tx - 0.25, tx, T),
    uReach: bandW * plateScale,
    uCornerPull: P.cornerPull,
    uStreak: P.edgeSmear,
    uWiden: P.cornerWidth,
    uSlab: 0.3 * P.opticalDepth,
    uEtaSpread: 0.06,
    uFocus: P.cornerFocus,
    uFocusK: 1,
    uFocusSplit: 0.056 * P.colorBleed,
    uRimLine: 0.09,
    uCornerOn: smooth(0.35, 1, morph),
    uDissolve: release,
    uGlow: 0.012 * P.colorBleed,
    uFaceDisp: 0.012 * P.dispersion,
    uVivid: 0.85,
    uDisp: P.dispersion,
    uDouble: P.doubleBevel,
    uBevelW: bandW * (1 - release),
    uSpec: P.specular,
    uKeep: keep,
    uSheen: P.sheen,
    uSweep: mix(-1.6, 1.6, smoother(0.9, tx - 0.1, T)),
    uLightAng: P.lightTurn * smoother(0.4, tx + 0.4, T),
    uPlateCol: P.plateColor,
    uLogoCol: P.logoColor,
  };
}
