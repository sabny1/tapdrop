import React, { memo, useEffect, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { Canvas, Fill, Shader, Skia, useCanvasRef } from '@shopify/react-native-skia';
import { Easing, useAnimatedReaction, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { dropLayout } from './DropReveal';
import { useEffectTime } from './EffectClock';
import { PORTAL_SKSL, portalLayout, ringGlow } from './portalShader';
import { useOnCanvasReady } from './useOnCanvasReady';

const BG = '#08080A'; // = colors.bg
/** Lama cincin berpindah dari posisi intro ke posisi app (ms). */
const MOVE_MS = 1200;

/** null kalau shader gagal di-compile; pemanggil lalu memakai latar statis. */
export const portalEffect = Skia.RuntimeEffect.Make(PORTAL_SKSL);

// Helper worklet harus didefinisikan sebelum worklet yang memakainya (lihat catatan di portalShader.ts).
function portalUniforms(k: number, grow: number, t: number, w: number, h: number, dpr: number) {
  'worklet';
  // Cincin intro tumbuh dari titik jatuhnya tetes di intro (DropReveal).
  const L = portalLayout(k, w, h, grow, dropLayout(w, h).y);
  return { uSize: [w, h], uTime: t, uCenter: [L.x, L.y], uRadius: L.r, uGlow: ringGlow(grow), uDpr: dpr };
}

/**
 * Latar app: busur cahaya portal yang bergerak pelan. Saat `focus` berpindah dari 'intro' ke 'app',
 * cincin yang tadinya membingkai logo intro bergeser naik dan membesar jadi busur di atas layar.
 * `grow` (0..1, digerakkan intro): cincin intro tumbuh dari titik jatuhnya tetes, kecil lalu
 * membesar, sambil menyala. Tanpa `grow` cincinnya langsung utuh.
 * `onReady`: dipanggil begitu latarnya benar-benar tampil di layar (lihat useOnCanvasReady).
 */
export const PortalBackdrop = memo(function PortalBackdrop(props: {
  focus: 'intro' | 'app';
  grow?: SharedValue<number>;
  onReady?: () => void;
}) {
  const { focus, onReady } = props;
  const ref = useCanvasRef();
  // Kanvasnya baru dipasang setelah ukuran layar diketahui; sampai itu ditunggu juga.
  useOnCanvasReady(ref, onReady);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Selama cincin berpindah digambar 60x per detik supaya geraknya halus; selain itu 15x cukup:
  // goyangan busurnya cuma beberapa dp per detik.
  const [moving, setMoving] = useState(false);
  const ambient = useEffectTime('ambient');
  const smooth = useEffectTime('smooth');
  const clock = moving ? smooth : ambient;
  const grown = useSharedValue(1);
  const grow = props.grow ?? grown;
  const k = useSharedValue(focus === 'app' ? 1 : 0);
  const dpr = PixelRatio.get();
  const { w, h } = size;
  // Nilai awal harus lengkap: Skia menolak shader yang uniform-nya kurang. Cincinnya padam sampai
  // reaksi di bawah mengisi nilai sebenarnya.
  const uniforms = useSharedValue(() => portalUniforms(focus === 'app' ? 1 : 0, 0, 0, 0, 0, dpr));

  const shownFocus = useRef(focus);
  useEffect(() => {
    if (shownFocus.current === focus) return;
    shownFocus.current = focus;
    k.set(withTiming(focus === 'app' ? 1 : 0, { duration: MOVE_MS, easing: Easing.inOut(Easing.cubic) }));
    setMoving(true);
    const id = setTimeout(() => setMoving(false), MOVE_MS);
    return () => clearTimeout(id);
  }, [focus, k]);

  // Pemicunya jam dan `grow` (input mapper = shared value di fungsi pertama). k dibaca saat jam
  // berdetak, jadi kanvas tetap digambar ulang sesuai batas fps walau withTiming-nya jalan tiap
  // vsync. `grow` diubah intro mengikuti jamnya sendiri (60 fps) dan diam setelah cincinnya utuh.
  useAnimatedReaction(
    () => [clock.get(), grow.get()],
    ([t, g]) => {
      uniforms.set(portalUniforms(k.get(), g, t, w, h, dpr));
    },
  );

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: BG }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.w === width && s.h === height ? s : { w: width, h: height }));
      }}
    >
      {portalEffect && w > 0 ? (
        /* Jangan pakai `opaque`: itu memaksa Skia memakai SurfaceView, dan di build release layar tab app jadi tidak
            tampak setelah kembali dari halaman yang dibuka di atasnya (Profile > All assets > kembali). Tanpa `opaque`
            Skia memakai TextureView. */
        <Canvas ref={ref} style={StyleSheet.absoluteFill}>
          <Fill>
            <Shader source={portalEffect} uniforms={uniforms} />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
});
