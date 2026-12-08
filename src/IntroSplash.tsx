import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { DROP_END, DropReveal, FALL_AT, IMPACT_AT, RING_END, ringProgress } from './effects/DropReveal';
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
/** Intro dilewati sebelum cincin portal utuh: sisa tumbuhnya diselesaikan dengan ini. */
const RING_FINISH = { duration: 450, easing: Easing.out(Easing.quad) };
/**
 * Splash bawaan Android (expo-splash-screen) masih memudar 400 ms (lama bawaannya) di atas layar ini
 * setelah jendela app mulai digambar. Tetes baru mulai jatuh setelahnya, supaya jatuhnya dari atas
 * layar terlihat utuh.
 */
const SPLASH_FADE = 0.45;
/**
 * Paling lama sekian ms sejak layar ini punya ukuran, intro menunggu kanvas tetes dan latar tampil
 * (lihat `canStart`). Lewat dari itu intro tetap dimulai, supaya app tidak tertahan di layar gelap.
 */
const START_TIMEOUT_MS = 5000;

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

/**
 * Intro mulai pergi: catat detik jam intro saat itu, dan kalau cincin portal belum utuh, selesaikan
 * tumbuhnya dengan animasinya sendiri. Tidak menunggu jam intro, yang mungkin belum mulai berjalan
 * (masih menunggu splash hilang dan frame lancar).
 */
function finishRing(time: SharedValue<number>, grow: SharedValue<number>, at: SharedValue<number>) {
  'worklet';
  if (at.get() >= 0) return;
  at.set(time.get());
  if (grow.get() < 1) grow.set(withTiming(1, RING_FINISH));
}

/**
 * Layar pembuka di atas latar portal (latar milik App). Tetes air jatuh dari atas ke tengah dan
 * riaknya jadi logo Tapdrop (DropReveal), cincin portal tumbuh dari titik jatuhnya, nama + tagline
 * naik, lalu `onLeave` dipanggil: App menampilkan isinya sementara layar ini memudar, lalu `onDone`.
 * Tap di mana saja untuk melewati. Semua animasinya mengikuti satu jam di UI thread, jadi tetap
 * serempak walau JS thread sibuk memasang isi app di bawahnya.
 *
 * `onLeave(logoDone)`: logoDone = logo sudah utuh, sama persis dengan logo di layar login (false
 * kalau dilewati sebelum itu). Cincin dan nama boleh belum selesai: keduanya tetap diselesaikan atau
 * dipudarkan.
 *
 * `ringGrow`: kemajuan tumbuhnya cincin portal (0..1), ditulis di sini dan dibaca latar portal.
 *
 * `canStart` (dari App): latar portal sudah tampil di layar dan sesi tersimpan sudah terbaca (isi app
 * di bawah layar ini sudah dipasang). Bersama kanvas tetes di sini yang sudah tampil, baru intro mulai:
 * saat app baru dibuka kanvas Skia bisa lebih dari satu detik belum tampil, dan tetes yang jatuh selama
 * itu tidak kelihatan.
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
  canStart: boolean;
  ringGrow: SharedValue<number>;
  onLeave: (logoDone: boolean) => void;
  onDone: () => void;
}) {
  const { leaving, holdLogo, canStart, ringGrow, onLeave, onDone } = props;
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ready = size.w > 0;
  // Kanvas tetes sudah tampil di layar. Kanvas itu baru bisa tampil setelah splash bawaan ditutup,
  // jadi saat ini splash paling cepat baru mulai memudar.
  const [dropShown, setDropShown] = useState(false);
  const onDropShown = useCallback(() => setDropShown(true), []);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setTimedOut(true), START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  // Mulai SPLASH_FADE setelah semuanya tampil (splash sudah hilang) dan frame-frame pertama app (yang
  // sering tersendat) lewat. Frame yang masih tersendat menahan animasinya sebentar (maxStep), bukan
  // melompatinya. Tanpa batas akhir: jam ini juga menyelesaikan cincin saat intro dilewati dan memicu
  // perginya intro; setelah semuanya utuh tidak ada yang digambar ulang (nilainya dijepit).
  const time = useEffectClock((dropShown && canStart) || timedOut, {
    fps: 60,
    maxStep: 1 / 30,
    delay: SPLASH_FADE,
    settleFrames: 8,
  });

  const fade = useSharedValue(1);
  const footer = useSharedValue(1);
  // Detik jam intro saat intro mulai pergi (-1 = belum).
  const finishAt = useSharedValue(-1);

  // Cincin portal tumbuh mengikuti jam intro, sampai intro mulai pergi: sejak itu finishRing yang
  // menyelesaikannya (set() di sini akan membatalkan animasi itu).
  useAnimatedReaction(
    () => time.get(),
    (t) => {
      if (finishAt.get() >= 0) return;
      ringGrow.set(ringProgress(t));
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
    scheduleOnUI(finishRing, time, ringGrow, finishAt);
    // set() sama dengan `.value =`, tapi bentuk itu yang diterima React Compiler (lint immutability).
    fade.set(withTiming(0, { duration: INTRO_FADE_MS, easing: Easing.inOut(Easing.quad) }));
    footer.set(withTiming(0, { duration: FOOTER_FADE_MS, easing: Easing.out(Easing.quad) }));
    const timer = setTimeout(onDone, INTRO_FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, time, ringGrow, finishAt, fade, footer, onDone]);

  const logoStyle = useAnimatedStyle(() => {
    // Dilewati sebelum tetes mulai jatuh (jam intro mungkin belum berjalan): logonya tidak ditampilkan
    // sama sekali, supaya tetes tidak jatuh di atas layar berikutnya saat jamnya berjalan belakangan.
    const at = finishAt.get();
    if (at >= 0 && at < FALL_AT) return { opacity: 0 };
    return { opacity: holdLogo ? 1 : fade.get() };
  });
  // Nilai turunan yang dijepit 0..1: di luar 0,6 detik naiknya nilainya tetap, jadi gaya teks di bawah
  // tidak dihitung dan dikirim ulang setiap detak jam intro.
  const textShown = useDerivedValue(() => textIn(time.get()));
  const textStyle = useAnimatedStyle(() => {
    const shown = textShown.get();
    return { opacity: shown * fade.get(), transform: [{ translateY: (1 - shown) * 14 }] };
  });
  const footerStyle = useAnimatedStyle(() => {
    const shown = textShown.get();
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
      <Pressable style={StyleSheet.absoluteFill} onPress={() => !leaving && onLeave(time.get() >= DROP_END)}>
        {ready ? (
          <Animated.View style={[brandStyles.logo, logoStyle]}>
            <DropReveal width={w} height={h} time={time} onReady={onDropShown} />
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
