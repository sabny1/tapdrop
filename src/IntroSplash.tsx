import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { DropReveal, IMPACT_AT, RING_END, ringProgress } from './effects/DropReveal';
import { introLogoY, portalLayout } from './effects/portalShader';
import { useEffectClock } from './effects/useEffectClock';
import { colors } from './ui';

/** Nama + tagline mulai naik (detik), saat cincin portal sudah lewat separuh jalan. */
const TEXT_AT = IMPACT_AT + 0.65;
const TEXT_DURATION = 0.6;
/** Logo, cincin, dan nama selesai muncul (detik). */
const REVEAL_END = Math.max(RING_END, TEXT_AT + TEXT_DURATION);
/** Detik logo ditahan setelah selesai muncul, sebelum masuk app. */
const HOLD = 0.6;
/** Lama layar intro memudar saat masuk app (ms). */
export const INTRO_FADE_MS = 650;
/** Tulisan bawah hilang lebih cepat, supaya tidak bertumpuk dengan isi app yang muncul di bawahnya. */
const FOOTER_FADE_MS = 220;
/** Intro dilewati sebelum cincin portal utuh: sisa tumbuhnya diselesaikan dalam sekian detik. */
const RING_FINISH = 0.45;
/**
 * Splash bawaan Android (expo-splash-screen) baru memudar 400 ms setelah layar pertama terpasang,
 * dan masih menutupi layar ini selama itu. Tetes baru mulai jatuh setelahnya, supaya jatuhnya dari
 * atas layar terlihat utuh.
 */
const SPLASH_FADE = 0.45;

/**
 * Posisi teks intro (dp) untuk layar selebar w dan setinggi h. Layar login memakai posisi yang sama
 * persis (logonya juga: DropReveal di pojok kiri atas layar), jadi saat intro memudar logo dan nama
 * Tapdrop tetap diam di tempatnya.
 */
export function introLayout(w: number, h: number) {
  return { textTop: introLogoY(h) + portalLayout(0, w, h).r + 26 };
}

function textIn(t: number) {
  'worklet';
  const s = Math.min(Math.max((t - TEXT_AT) / TEXT_DURATION, 0), 1);
  return 1 - (1 - s) * (1 - s) * (1 - s);
}

/** Intro mulai pergi: kalau cincin portal belum utuh, sisa tumbuhnya dipercepat dari titik ini. */
function finishRing(time: SharedValue<number>, grow: SharedValue<number>, at: SharedValue<number>, from: SharedValue<number>) {
  'worklet';
  if (at.get() >= 0 || grow.get() >= 1) return;
  at.set(time.get());
  from.set(grow.get());
}

/**
 * Layar pembuka di atas latar portal (latar milik App). Tetes air jatuh dari atas ke tengah dan
 * riaknya jadi logo Tapdrop (DropReveal), cincin portal tumbuh dari titik jatuhnya, nama + tagline
 * naik, lalu `onLeave` dipanggil: App menampilkan isinya sementara layar ini memudar, lalu `onDone`.
 * Tap di mana saja untuk melewati. Semua animasinya mengikuti satu jam di UI thread, jadi tetap
 * serempak walau JS thread sibuk memasang isi app di bawahnya.
 *
 * `onLeave(revealDone)`: revealDone = logo, cincin, dan nama sudah selesai muncul (false kalau
 * dilewati di tengah jalan).
 *
 * `ringGrow`: kemajuan tumbuhnya cincin portal (0..1), ditulis di sini dan dibaca latar portal.
 *
 * `holdLogo` (diputuskan App saat intro mulai pergi): logo di sini tidak ikut memudar. Layar login
 * di bawahnya menggambar logo yang sama persis dan baru menampilkannya saat layar ini dilepas, jadi
 * pergantiannya tidak terlihat. Kalau keduanya tampak bersamaan, bagian logo yang tembus pandang
 * tergambar dua kali dan logonya berkedip lebih terang. Nama dan tagline tetap memudar: warnanya
 * buram penuh, jadi tumpukan dua salinannya tidak kelihatan.
 */
export function IntroSplash(props: {
  leaving: boolean;
  holdLogo: boolean;
  ringGrow: SharedValue<number>;
  onLeave: (revealDone: boolean) => void;
  onDone: () => void;
}) {
  const { leaving, holdLogo, ringGrow, onLeave, onDone } = props;
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ready = size.w > 0;
  // Mulai setelah splash hilang dan frame-frame pertama app (yang sering tersendat) lewat. Frame
  // yang masih tersendat menahan animasinya sebentar (maxStep), bukan melompatinya. Tanpa batas
  // akhir: jam ini juga menyelesaikan cincin saat intro dilewati dan memicu perginya intro; setelah
  // semuanya utuh tidak ada yang digambar ulang (nilainya dijepit).
  const time = useEffectClock(ready, { fps: 60, maxStep: 1 / 30, delay: SPLASH_FADE, settleFrames: 8 });

  const fade = useSharedValue(1);
  const footer = useSharedValue(1);
  // Detik intro mulai pergi sebelum cincin utuh (-1 = belum), dan kemajuan cincin saat itu.
  const finishAt = useSharedValue(-1);
  const finishFrom = useSharedValue(0);

  // Cincin portal tumbuh mengikuti jam intro.
  useAnimatedReaction(
    () => time.get(),
    (t) => {
      const at = finishAt.get();
      if (at < 0) {
        ringGrow.set(ringProgress(t));
        return;
      }
      const s = Math.min(Math.max((t - at) / RING_FINISH, 0), 1);
      ringGrow.set(finishFrom.get() + (1 - finishFrom.get()) * (1 - (1 - s) * (1 - s)));
    },
  );

  // Semuanya sudah muncul dan ditahan sebentar: masuk app.
  useAnimatedReaction(
    () => time.get() >= REVEAL_END + HOLD,
    (due, wasDue) => {
      if (due && !wasDue) scheduleOnRN(onLeave, true);
    },
  );

  useEffect(() => {
    if (!leaving) return;
    scheduleOnUI(finishRing, time, ringGrow, finishAt, finishFrom);
    // set() sama dengan `.value =`, tapi bentuk itu yang diterima React Compiler (lint immutability).
    fade.set(withTiming(0, { duration: INTRO_FADE_MS, easing: Easing.inOut(Easing.quad) }));
    footer.set(withTiming(0, { duration: FOOTER_FADE_MS, easing: Easing.out(Easing.quad) }));
    const timer = setTimeout(onDone, INTRO_FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, time, ringGrow, finishAt, finishFrom, fade, footer, onDone]);

  const logoStyle = useAnimatedStyle(() => ({ opacity: holdLogo ? 1 : fade.get() }));
  const textStyle = useAnimatedStyle(() => {
    const shown = textIn(time.get());
    return { opacity: shown * fade.get(), transform: [{ translateY: (1 - shown) * 14 }] };
  });
  const footerStyle = useAnimatedStyle(() => {
    const shown = textIn(time.get());
    return { opacity: shown * footer.get(), transform: [{ translateY: (1 - shown) * 14 }] };
  });

  const { w, h } = size;
  const layout = introLayout(w, h);

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.w === width && s.h === height ? s : { w: width, h: height }));
      }}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={() => !leaving && onLeave(time.get() >= REVEAL_END)}>
        {ready ? (
          <Animated.View style={[brandStyles.logo, logoStyle]}>
            <DropReveal width={w} height={h} time={time} />
          </Animated.View>
        ) : null}

        <Animated.View style={[brandStyles.below, { top: layout.textTop }, textStyle]}>
          <Text style={brandStyles.brand}>Tapdrop</Text>
          <Text style={brandStyles.tagline}>Tap. Pay. Done.</Text>
        </Animated.View>

        <Animated.Text style={[s.footer, { bottom: Math.max(42, insets.bottom + 24) }, footerStyle]}>
          Powered by Solana Pay
        </Animated.Text>
      </Pressable>
    </View>
  );
}

/** Gaya logo dan nama Tapdrop, dipakai bersama oleh intro dan layar login. */
export const brandStyles = StyleSheet.create({
  logo: { position: 'absolute', left: 0, top: 0 },
  below: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 6 },
  brand: { color: colors.text, fontSize: 38, fontWeight: '700', letterSpacing: -1 },
  tagline: { color: colors.muted, fontSize: 16, fontWeight: '500' },
});

const s = StyleSheet.create({
  footer: {
    position: 'absolute',
    alignSelf: 'center',
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
});
