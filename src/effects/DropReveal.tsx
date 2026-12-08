import React, { memo, useMemo } from 'react';
import { Canvas, PaintStyle, Picture, Skia, StrokeJoin, useCanvasRef, type SkCanvas } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { introLogoY } from './portalShader';
import { useOnCanvasReady } from './useOnCanvasReady';

/*
 * Intro Tapdrop: tetes air jatuh dari atas layar ke tengah, menggepeng saat mendarat, lalu dua riak
 * mengembang dari tetes itu dan berhenti sebagai dua garis logo. Bersamaan dengan riaknya, cincin
 * portal di latar tumbuh dari titik jatuh, kecil lalu membesar (ringProgress, dipakai PortalBackdrop).
 * Digambar dengan path Skia biasa (tanpa shader atau tekstur), dan frame terakhirnya persis logo
 * Tapdrop, jadi layar login cukup menggambar frame itu.
 */

// Bentuk logo dalam satuan desain, sama dengan scripts/gen-brand.mjs. Tetes: lingkaran jari-jari r,
// ujungnya TIP * r di atas pusat lingkaran.
const TIP = 2.1;
/** Tetes padat. */
const CORE_R = 14;
/** Garis tengah lalu garis luar; delay = detik setelah tetes mendarat, duration = lama mengembang. */
const RIPPLES = [
  { r: 24, stroke: 5, opacity: 0.75, delay: 0.02, duration: 0.55 },
  { r: 34, stroke: 4.5, opacity: 0.45, delay: 0.1, duration: 0.65 },
];
const OUTER = RIPPLES[1];
/** Tinggi logo termasuk tebal garis luar. */
const LOGO_H = (TIP + 1) * OUTER.r + OUTER.stroke;
/** Jarak pusat lingkaran tetes di bawah titik tengah logo (titik tengah kotak batasnya). */
const CIRCLE_BELOW = LOGO_H / 2 - OUTER.r - OUTER.stroke / 2;
/** Tinggi logo relatif lebar layar. */
const LOGO_SCALE = 0.34;
// = colors.text. ui.tsx tidak diimpor di sini: ui.tsx memakai PortalBackdrop, yang memakai file ini.
const MARK = '#F5F5F7';
const FILL = PaintStyle.Fill;
const STROKE = PaintStyle.Stroke;
// Ujung garis riak dibulatkan seperti logo dari gen-brand.mjs. Sambungan bawaan Skia (miter) membuat
// ujungnya runcing dan sekitar 3 satuan lebih tinggi, jadi beda dari ikon app dan posisinya bergeser.
const ROUND_JOIN = StrokeJoin.Round;

/** Tetes mulai jatuh (detik). */
export const FALL_AT = 0.05;
/** Tetes mendarat (detik). */
export const IMPACT_AT = 0.8;
/** Kecepatan awal jatuh relatif kecepatan rata-ratanya; sisanya percepatan, seperti gravitasi. */
const FALL_KICK = 0.15;
/** Tetes memanjang sebanyak ini saat jatuh paling cepat, dan menggepeng sebanyak ini saat mendarat. */
const STRETCH = 0.3;
const SQUASH = 0.26;
/** Lama tetes berubah dari memanjang ke gepeng saat menyentuh, lalu lama pantulannya mereda (detik). */
const HIT = 0.035;
const SETTLE = 0.45;
/** Detik terakhir gambarnya berubah; setelah ini logo sudah utuh dan kanvasnya tidak digambar ulang. */
export const DROP_END = IMPACT_AT + Math.max(HIT + SETTLE, ...RIPPLES.map((r) => r.delay + r.duration));
/** Cincin portal tumbuh mulai saat tetes mendarat, selama ini (detik). */
const RING_DURATION = 1.3;
export const RING_END = IMPACT_AT + RING_DURATION;

// Catatan: plugin Worklets mengubah fungsi worklet jadi `const` yang menangkap worklet lain saat
// didefinisikan, jadi helper harus ditulis SEBELUM worklet yang memakainya.

function clamp01(x: number) {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}

function smoothstep(a: number, b: number, x: number) {
  'worklet';
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Melambat sampai lewat sedikit dari 1 (sekitar 6%), lalu kembali tepat ke 1 di s = 1. */
function backOut(s: number) {
  'worklet';
  const c = 1.3;
  const u = s - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

export type DropLayout = {
  /** dp per satuan desain logo. */
  unit: number;
  /** Pusat lingkaran tetes = titik jatuhnya (dp). */
  x: number;
  y: number;
  /** Tinggi kanvas: dari atas layar (tempat tetes mulai jatuh) sampai sedikit di bawah logo. */
  height: number;
};

/** Letak logo intro di layar w x h (dp). Titik tengah logo di introLogoY(h), seperti cincin portal intro. */
export function dropLayout(w: number, h: number): DropLayout {
  'worklet';
  const unit = (w * LOGO_SCALE) / LOGO_H;
  const y = introLogoY(h) + CIRCLE_BELOW * unit;
  // Diberi ruang untuk garis luar yang sempat mengembang lewat sedikit dari tempatnya.
  return { unit, x: w / 2, y, height: Math.ceil(y + (OUTER.r * 1.12 + OUTER.stroke) * unit) };
}

/** Kemajuan tumbuhnya cincin portal pada detik t: 0 sampai tetes mendarat, lalu naik rata ke 1. */
export function ringProgress(t: number) {
  'worklet';
  return clamp01((t - IMPACT_AT) / RING_DURATION);
}

/** Path tetes yang pusat lingkarannya (cx, cy), dengan jari-jari mendatar rx dan tegak ry. */
function dropPath(cx: number, cy: number, rx: number, ry: number) {
  'worklet';
  const b = Skia.PathBuilder.Make();
  // Sisi kanan: kurva dari ujung ke (r, 0) yang menyambung tegak lurus dengan lingkaran; lalu
  // setengah lingkaran bawah, dan sisi kiri kembali ke ujung.
  b.moveTo(cx, cy - TIP * ry);
  b.cubicTo(cx + 0.3 * rx, cy - (TIP - 0.65) * ry, cx + rx, cy - 0.85 * ry, cx + rx, cy);
  b.arcToOval(Skia.XYWHRect(cx - rx, cy - ry, 2 * rx, 2 * ry), 0, 180, false);
  b.cubicTo(cx - rx, cy - 0.85 * ry, cx - 0.3 * rx, cy - (TIP - 0.65) * ry, cx, cy - TIP * ry);
  b.close();
  return b.detach();
}

/** Gepengnya tetes `since` detik setelah mendarat (positif = gepeng, negatif = memanjang). */
function squashAt(since: number) {
  'worklet';
  // Dari memanjang (kecepatan jatuh penuh) ke gepeng dalam HIT detik, lalu memantul dan mereda.
  if (since < HIT) return mix(-STRETCH, SQUASH, smoothstep(0, HIT, since));
  const u = since - HIT;
  if (u >= SETTLE) return 0;
  const bounce = Math.exp(-u / 0.1) * Math.cos(2 * Math.PI * 3.2 * u);
  return SQUASH * bounce * (1 - smoothstep(SETTLE * 0.6, SETTLE, u));
}

/** Menggambar intro pada detik t. Untuk t >= DROP_END hasilnya logo Tapdrop utuh. */
function drawDrop(canvas: SkCanvas, t: number, layout: DropLayout) {
  'worklet';
  const { unit, x, y } = layout;
  const r = CORE_R * unit;
  const done = t >= DROP_END;
  const since = t - IMPACT_AT;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(MARK));

  // Riak, di belakang tetes: mengembang dari tepi tetes sampai jadi garis logo.
  paint.setStyle(STROKE);
  paint.setStrokeJoin(ROUND_JOIN);
  for (const ripple of RIPPLES) {
    const s = done ? 1 : clamp01((since - ripple.delay) / ripple.duration);
    if (s <= 0) continue;
    const rr = mix(CORE_R, ripple.r, s >= 1 ? 1 : backOut(s)) * unit;
    paint.setAlphaf(ripple.opacity * smoothstep(0, 0.3, s));
    paint.setStrokeWidth(ripple.stroke * unit);
    canvas.drawPath(dropPath(x, y, rr, rr), paint);
  }

  // Tetes: jatuh makin cepat sambil memanjang, lalu menggepeng dan memantul di tempatnya. Yang
  // diikuti bagian bawahnya, jadi tetes menyentuh "lantai" tepat di titik jatuh.
  let stretch = 0;
  let bottom = y + r;
  if (since < 0) {
    const s = clamp01((t - FALL_AT) / (IMPACT_AT - FALL_AT));
    // Mulai tepat di atas tepi layar.
    bottom = mix(-0.2 * r, y + r, FALL_KICK * s + (1 - FALL_KICK) * s * s);
    // Kecepatan saat ini relatif kecepatan saat mendarat, 0..1.
    stretch = (STRETCH * (FALL_KICK + 2 * (1 - FALL_KICK) * s)) / (2 - FALL_KICK);
  } else if (!done) {
    stretch = -squashAt(since);
  }
  const ry = r * (1 + stretch);
  const rx = r / Math.sqrt(1 + stretch);
  paint.setStyle(FILL);
  paint.setAlphaf(1);
  canvas.drawPath(dropPath(x, bottom - ry, rx, ry), paint);
}

/**
 * Kanvas intro tetes air, selebar layar dari atas layar sampai sedikit di bawah logo; letakkan di
 * pojok kiri atas layar (0, 0). Hanya digambar ulang selama tetes jatuh sampai DROP_END.
 * @param width lebar layar (dp)
 * @param height tinggi layar (dp)
 * @param time detik sejak intro mulai (UI thread); layar login memberi DROP_END (logo utuh)
 * @param onReady dipanggil begitu kanvasnya benar-benar tampil di layar (lihat useOnCanvasReady)
 */
export const DropReveal = memo(function DropReveal(props: {
  width: number;
  height: number;
  time: SharedValue<number>;
  onReady?: () => void;
}) {
  const { width, height, time, onReady } = props;
  const ref = useCanvasRef();
  useOnCanvasReady(ref, onReady);
  const layout = useMemo(() => dropLayout(width, height), [width, height]);
  // Di luar FALL_AT..DROP_END gambarnya tidak berubah. Nilai yang dijepit di sana tidak berubah lagi,
  // jadi gambar tidak dibuat ulang dan kanvasnya tidak digambar ulang.
  const frame = useDerivedValue(() => Math.min(Math.max(time.get(), FALL_AT), DROP_END));
  const picture = useDerivedValue(() => {
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, layout.height));
    drawDrop(canvas, frame.get(), layout);
    return recorder.finishRecordingAsPicture();
  });

  return (
    <Canvas ref={ref} pointerEvents="none" style={{ width, height: layout.height }}>
      <Picture picture={picture} />
    </Canvas>
  );
});
