/*
 * Glow untuk tepi kartu: dua cahaya lembut (ungu dan cyan) yang terus berputar mengelilingi tepi
 * kartu di sisi dalamnya, sekaligus menyalakan garis border di dekatnya.
 * File ini tanpa import supaya bisa dipakai juga oleh script pratinjau di Node.
 */

export const CARD_GLOW_SKSL = `
uniform float2 uSize;    // ukuran kartu (border box), dp
uniform float uRadius;   // radius sudut, dp
uniform float2 uB1;      // pusat cahaya ungu, dp
uniform float2 uB2;      // pusat cahaya cyan, dp
uniform float uPulse;    // 0..1, napas pelan
uniform float uDpr;

const float3 VIOLET = float3(0.62, 0.38, 1.0);
const float3 CYAN = float3(0.16, 0.78, 0.96);

float sdRoundRect(float2 p, float2 b, float r) {
  float2 q = abs(p) - b + r;
  return length(max(q, float2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

half4 main(float2 xy) {
  float2 c = uSize * 0.5;
  float d = sdRoundRect(xy - c, c, uRadius);   // - di dalam kartu
  float aa = 1.0 / uDpr;
  float inside = 1.0 - smoothstep(-aa, 0.0, d);
  float S = min(uSize.x, uSize.y);
  float2 v1 = xy - uB1;
  float2 v2 = xy - uB2;
  float r1 = dot(v1, v1);
  float r2 = dot(v2, v2);

  // Cahaya di dalam kartu, paling kuat dekat tepi.
  float edge = exp(d / (S * 0.2));
  float3 glow = (VIOLET * exp(-r1 / (S * S * 0.22)) * 0.30 + CYAN * exp(-r2 / (S * S * 0.30)) * 0.24) * edge;
  // Garis border 1 dp yang menyala di dekat cahaya.
  float line = 1.0 - smoothstep(0.35, 0.35 + 1.5 * aa, abs(d + 0.5));
  float3 rim = VIOLET * exp(-r1 / (S * S * 0.5)) * 0.85 + CYAN * exp(-r2 / (S * S * 0.6)) * 0.7;

  float3 col = (glow * (0.8 + 0.2 * uPulse) + line * rim) * inside;
  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  return half4(col, a);
}
`;

/** Detik untuk satu putaran penuh cahaya mengelilingi kartu. */
export const CARD_GLOW_PERIOD = 14;

/** Titik di keliling kartu (masuk `inset` dp dari tepi) untuk t 0..1, searah jarum jam dari kiri atas. */
export function perimeterPoint(t: number, w: number, h: number, inset: number) {
  'worklet';
  const W = Math.max(1, w - 2 * inset);
  const H = Math.max(1, h - 2 * inset);
  let s = (((t % 1) + 1) % 1) * 2 * (W + H);
  if (s < W) return { x: inset + s, y: inset };
  s -= W;
  if (s < H) return { x: w - inset, y: inset + s };
  s -= H;
  if (s < W) return { x: w - inset - s, y: h - inset };
  s -= W;
  return { x: inset, y: h - inset - s };
}

/** Uniform glow kartu pada detik `time`. `phase` menggeser posisi awal tiap kartu. */
export function cardGlowUniforms(time: number, w: number, h: number, radius: number, phase: number, dpr: number) {
  'worklet';
  const t = time / CARD_GLOW_PERIOD + phase;
  const inset = Math.min(w, h) * 0.12;
  const b1 = perimeterPoint(t, w, h, inset);
  const b2 = perimeterPoint(t + 0.5, w, h, inset);
  return {
    uSize: [w, h],
    uRadius: radius,
    uB1: [b1.x, b1.y],
    uB2: [b2.x, b2.y],
    uPulse: 0.5 + 0.5 * Math.sin((time * 2 * Math.PI) / 5 + phase * 6.28),
    uDpr: dpr,
  };
}
