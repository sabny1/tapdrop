import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Backdrop, LogoBadge, colors } from './ui';

// Harus sama dengan "imageWidth" splash di app.json, supaya pergantian dari splash
// native ke layar ini mulus: logo di posisi & ukuran yang sama, latar warna yang sama.
const LOGO = 128;
const DURATION = 1100; // lama progress bar terisi

/**
 * Layar pembuka beranimasi (JS, tanpa library native): melanjutkan splash native,
 * lalu latar berubah ke gradasi, gelombang NFC berdenyut, nama + tagline naik,
 * progress bar terisi, dan seluruh layar memudar menampilkan app.
 */
export function IntroSplash({ onDone }: { onDone: () => void }) {
  const [a] = useState(() => ({
    solid: new Animated.Value(1), // latar polos (= splash native) yang memudar ke gradasi
    pulse: new Animated.Value(0),
    text: new Animated.Value(0),
    progress: new Animated.Value(0),
    fade: new Animated.Value(1),
    rings: [0, 1, 2].map(() => new Animated.Value(0)),
  }));

  useEffect(() => {
    const rings = Animated.loop(
      Animated.stagger(
        380,
        a.rings.map((r) =>
          Animated.sequence([
            Animated.timing(r, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(r, { toValue: 0, duration: 0, useNativeDriver: true }),
          ]),
        ),
      ),
    );
    rings.start();

    const intro = Animated.sequence([
      Animated.parallel([
        Animated.timing(a.solid, { toValue: 0, duration: 450, useNativeDriver: true }),
        Animated.timing(a.pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(a.text, {
          toValue: 1,
          duration: 500,
          delay: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(a.progress, {
          toValue: 1,
          duration: DURATION,
          delay: 200,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: false,
        }),
      ]),
      Animated.timing(a.fade, { toValue: 0, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    intro.start(({ finished }) => finished && onDone());

    return () => {
      rings.stop();
      intro.stop();
    };
  }, [a, onDone]);

  const logoScale = a.pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] });
  const textShift = a.text.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const barWidth = a.progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: a.fade }]}>
      <Backdrop />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, opacity: a.solid }]} />

      {/* Logo tepat di tengah layar, seperti splash native. */}
      <View style={s.centerFill}>
        <View style={s.logoWrap}>
          {a.rings.map((r, i) => (
            <Animated.View
              key={i}
              style={[
                s.ring,
                {
                  opacity: r.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
                  transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
                },
              ]}
            />
          ))}
          <Animated.View style={{ transform: [{ scale: logoScale }] }}>
            <LogoBadge size={LOGO} />
          </Animated.View>
        </View>
      </View>

      {/* Teks di bawah logo. */}
      <Animated.View style={[s.below, { opacity: a.text, transform: [{ translateY: textShift }] }]}>
        <Text style={s.brand}>TapPay</Text>
        <Text style={s.tagline}>Tap. Bayar. Beres.</Text>
        <View style={s.track}>
          <Animated.View style={[s.bar, { width: barWidth }]} />
        </View>
      </Animated.View>

      <Animated.Text style={[s.footer, { opacity: a.text }]}>Powered by Solana Pay</Animated.Text>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  centerFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrap: { width: LOGO * 2, height: LOGO * 2, alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    width: LOGO,
    height: LOGO,
    borderRadius: LOGO / 2,
    borderWidth: 1,
    borderColor: colors.text,
  },
  below: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    marginTop: LOGO / 2 + 44,
    alignItems: 'center',
    gap: 6,
  },
  brand: { color: colors.text, fontSize: 38, fontWeight: '700', letterSpacing: -1 },
  tagline: { color: colors.muted, fontSize: 16, fontWeight: '500' },
  track: {
    width: 140,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    marginTop: 18,
  },
  bar: { height: '100%', borderRadius: 3, backgroundColor: colors.ink },
  footer: {
    position: 'absolute',
    bottom: 42,
    alignSelf: 'center',
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
});
