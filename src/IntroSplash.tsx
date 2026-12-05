import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useImage } from '@shopify/react-native-skia';
import { GLASS, GLASS_END } from './effects/glassShader';
import { GlassReveal, glassEffect } from './effects/GlassReveal';
import { introLogoY, portalLayout } from './effects/portalShader';
import { useEffectClock } from './effects/useEffectClock';
import { LogoBadge, colors } from './ui';

const SDF = require('../assets/logo-sdf.png');
/** Detik logo ditahan setelah selesai muncul, sebelum masuk app. */
const HOLD = 0.6;
/** Lama layar intro memudar saat masuk app (ms). */
export const INTRO_FADE_MS = 650;

/**
 * Layar pembuka di atas latar portal (latar milik App, cincinnya sedang membingkai logo).
 * Logo Tapdrop muncul lewat glass reveal, nama + tagline naik saat kaca melepas logo, lalu
 * `onLeave` dipanggil: App menampilkan isinya sementara layar ini memudar, lalu `onDone`.
 * Tap di mana saja untuk melewati. Kalau shader tidak tersedia, logo cukup muncul memudar.
 */
export function IntroSplash(props: { leaving: boolean; onLeave: () => void; onDone: () => void }) {
  const { leaving, onLeave, onDone } = props;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [failed, setFailed] = useState(false);
  const sdf = useImage(SDF, () => setFailed(true));
  const useGlass = !!glassEffect && !failed;
  const ready = size.w > 0 && (!useGlass || !!sdf);
  const time = useEffectClock(ready, 60);

  const text = useSharedValue(0);
  const logo = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (!ready) return;
    const shown = useGlass ? GLASS_END : 0.8;
    if (!useGlass) logo.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });
    const textAt = useGlass ? GLASS.present - 0.15 : 0.3;
    text.value = withDelay(textAt * 1000, withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) }));
    const timer = setTimeout(onLeave, (shown + HOLD) * 1000);
    return () => clearTimeout(timer);
  }, [ready, useGlass, logo, text, onLeave]);

  useEffect(() => {
    if (!leaving) return;
    fade.value = withTiming(0, { duration: INTRO_FADE_MS, easing: Easing.inOut(Easing.quad) });
    const timer = setTimeout(onDone, INTRO_FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, fade, onDone]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: text.value,
    transform: [{ translateY: (1 - text.value) * 14 }],
  }));
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logo.value,
    transform: [{ scale: 0.92 + 0.08 * logo.value }],
  }));

  const { w, h } = size;
  const cy = introLogoY(h);
  const ring = portalLayout(0, w, h).r;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, fadeStyle]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.w === width && s.h === height ? s : { w: width, h: height }));
      }}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={() => !leaving && onLeave()}>
        {ready && useGlass && sdf ? (
          <View style={[s.glass, { top: cy - w / 2 }]}>
            <GlassReveal size={w} time={time} sdf={sdf} />
          </View>
        ) : null}
        {ready && !useGlass ? (
          <Animated.View style={[s.fallback, { top: cy - 64 }, logoStyle]}>
            <LogoBadge size={128} />
          </Animated.View>
        ) : null}

        <Animated.View style={[s.below, { top: cy + ring + 26 }, textStyle]}>
          <Text style={s.brand}>Tapdrop</Text>
          <Text style={s.tagline}>Tap. Pay. Done.</Text>
        </Animated.View>

        <Animated.Text style={[s.footer, textStyle]}>Powered by Solana Pay</Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  glass: { position: 'absolute', left: 0 },
  fallback: { position: 'absolute', alignSelf: 'center' },
  below: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 6 },
  brand: { color: colors.text, fontSize: 38, fontWeight: '700', letterSpacing: -1 },
  tagline: { color: colors.muted, fontSize: 16, fontWeight: '500' },
  footer: {
    position: 'absolute',
    bottom: 42,
    alignSelf: 'center',
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
});
