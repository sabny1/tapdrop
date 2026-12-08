import React, { memo, useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { Canvas, Circle, Line, LinearGradient, Path, Skia, vec, type SkPath } from '@shopify/react-native-skia';
import type { PricePoint } from '../coingecko';

/** Jarak garis dari tepi kiri/kanan dan atas/bawah kanvas (dp), supaya garis dan titiknya tidak terpotong. */
const PAD_X = 4;
const PAD_Y = 14;
/** Rentang harga minimal 0,4% dari harga tengah: stablecoin tidak terlihat bergejolak karena selisih kecil. */
const MIN_SPAN = 0.004;
/** Geseran ke samping (dp) sebelum grafik mulai menampilkan harga di bawah jari. */
const SCRUB_SLOP = 6;

type Geometry = { line: SkPath; fill: SkPath; xs: number[]; ys: number[] };

/**
 * Path garis harga dan area di bawahnya untuk kanvas width x height. Sumbu x = waktu, dari `from` sampai
 * `to` (default: titik pertama sampai terakhir); titik di luar jendela itu memperlebar jendelanya.
 */
function buildGeometry(
  points: PricePoint[],
  width: number,
  height: number,
  from: number | undefined,
  to: number | undefined,
): Geometry | null {
  if (width <= 0 || points.length < 2) return null;
  const t0 = Math.min(from ?? Infinity, points[0].time);
  const t1 = Math.max(to ?? -Infinity, points[points.length - 1].time);
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    min = Math.min(min, p.price);
    max = Math.max(max, p.price);
  }
  const mid = (min + max) / 2;
  if (max - min < mid * MIN_SPAN) {
    min = mid * (1 - MIN_SPAN / 2);
    max = mid * (1 + MIN_SPAN / 2);
  }
  const w = width - 2 * PAD_X;
  const h = height - 2 * PAD_Y;
  const xs = points.map((p) => PAD_X + (t1 === t0 ? w / 2 : ((p.time - t0) / (t1 - t0)) * w));
  const ys = points.map((p) => PAD_Y + (1 - (p.price - min) / (max - min)) * h);

  const line = Skia.PathBuilder.Make();
  const fill = Skia.PathBuilder.Make();
  line.moveTo(xs[0], ys[0]);
  fill.moveTo(xs[0], height);
  fill.lineTo(xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) {
    line.lineTo(xs[i], ys[i]);
    fill.lineTo(xs[i], ys[i]);
  }
  fill.lineTo(xs[xs.length - 1], height);
  fill.close();
  return { line: line.detach(), fill: fill.detach(), xs, ys };
}

/** Indeks titik yang posisi x-nya paling dekat dengan `x`. */
function nearestIndex(xs: number[], x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) {
    if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
  }
  return best;
}

/** "#30D158" + 0.3 -> "rgba(48,209,88,0.3)". */
function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/**
 * Grafik garis harga (Skia) dengan area bergradasi di bawahnya. Geser jari ke samping di atas grafik untuk melihat
 * harga di satu titik (`onScrub`, null saat jari diangkat). Geser tegak tetap menggulir layar.
 */
export const PriceChart = memo(function PriceChart(props: {
  points: PricePoint[];
  /** Warna garis, hex 6 digit. */
  color: string;
  height?: number;
  /**
   * Jendela waktu sumbu x (ms). Tanpa ini garisnya direntangkan dari titik pertama sampai terakhir; dengan
   * ini, waktu tanpa data (pool yang baru dibuat, atau tidak ada transaksi lagi) tampil kosong.
   */
  from?: number;
  to?: number;
  onScrub?: (point: PricePoint | null) => void;
  accessibilityLabel?: string;
}) {
  const { points, color, from, to, onScrub } = props;
  const height = props.height ?? 180;
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const geometry = useMemo(() => buildGeometry(points, width, height, from, to), [points, width, height, from, to]);

  const responder = useMemo(() => {
    const pick = (x: number) => {
      if (!geometry) return;
      const i = nearestIndex(geometry.xs, x);
      setActive(i);
      onScrub?.(points[i]);
    };
    const release = () => {
      setActive(null);
      onScrub?.(null);
    };
    return PanResponder.create({
      // Grafik baru mengambil sentuhan saat jari bergeser ke samping. Geser tegak yang dimulai di atas
      // grafik tetap menggulir layar; geser samping yang sudah jalan tidak direbut ScrollView.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        geometry !== null && Math.abs(g.dx) > SCRUB_SLOP && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: (e) => pick(e.nativeEvent.locationX),
      onPanResponderMove: (e) => pick(e.nativeEvent.locationX),
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, [geometry, points, onScrub]);

  const shown = geometry && active !== null && active < geometry.xs.length ? active : null;
  const dot = geometry ? (shown ?? geometry.xs.length - 1) : 0;

  return (
    <View
      style={{ height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={props.accessibilityLabel}
      {...responder.panHandlers}
    >
      {/* Kanvas tidak menerima sentuhan, jadi posisi jari selalu relatif terhadap View di atas. */}
      {geometry ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path path={geometry.fill} style="fill">
            <LinearGradient start={vec(0, PAD_Y)} end={vec(0, height)} colors={[rgba(color, 0.32), rgba(color, 0)]} />
          </Path>
          <Path path={geometry.line} style="stroke" strokeWidth={2} strokeJoin="round" strokeCap="round" color={color} />
          {shown !== null ? (
            <Line
              p1={vec(geometry.xs[shown], 0)}
              p2={vec(geometry.xs[shown], height)}
              color="rgba(255,255,255,0.3)"
              strokeWidth={1}
            />
          ) : null}
          <Circle cx={geometry.xs[dot]} cy={geometry.ys[dot]} r={shown !== null ? 5 : 3.5} color={color} />
        </Canvas>
      ) : null}
    </View>
  );
});
