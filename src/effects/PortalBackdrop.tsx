import React, { useEffect, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { PORTAL_SKSL, portalLayout } from './portalShader';
import { useEffectClock } from './useEffectClock';

const BG = '#08080A'; // = colors.bg

/** null kalau shader gagal di-compile; pemanggil lalu memakai latar statis. */
export const portalEffect = Skia.RuntimeEffect.Make(PORTAL_SKSL);

/**
 * Latar app: busur cahaya portal yang bergerak pelan. Saat `focus` berpindah dari 'intro' ke 'app',
 * cincin yang tadinya membingkai logo intro bergeser naik dan membesar jadi busur di atas layar.
 */
export function PortalBackdrop({ focus }: { focus: 'intro' | 'app' }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const time = useEffectClock();
  const k = useSharedValue(focus === 'app' ? 1 : 0);
  const glow = useSharedValue(0);

  useEffect(() => {
    glow.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) });
  }, [glow]);
  useEffect(() => {
    k.value = withTiming(focus === 'app' ? 1 : 0, { duration: 1200, easing: Easing.inOut(Easing.cubic) });
  }, [focus, k]);

  const dpr = PixelRatio.get();
  const { w, h } = size;
  const uniforms = useDerivedValue(() => {
    const L = portalLayout(k.value, w, h);
    return { uSize: [w, h], uTime: time.value, uCenter: [L.x, L.y], uRadius: L.r, uGlow: glow.value, uDpr: dpr };
  });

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
        <Canvas style={StyleSheet.absoluteFill} opaque>
          <Fill>
            <Shader source={portalEffect} uniforms={uniforms} />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}
