import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProviders } from '../components/app-providers';
import { ContentHiddenContext, EffectClockProvider } from '../effects/EffectClock';
import { IntroSplash } from '../IntroSplash';
import { IntroHoldsLogoContext, IntroStageContext, type IntroStage } from '../introStage';
import { useOnboarding } from '../profile';
import { useSession } from '../session';
import { Backdrop, colors } from '../ui';

// Latar portal digambar sekali di sini, di belakang navigator, jadi semua layar harus transparan.
const NAV_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: 'transparent',
    card: 'transparent',
    text: colors.text,
    border: colors.border,
    primary: colors.text,
  },
};

const SCREEN_OPTIONS = {
  headerShown: false,
  // Pergantian login <-> tab app dianimasikan sendiri oleh AppStack.
  animation: 'none',
  contentStyle: { backgroundColor: 'transparent' },
} as const;

/** Halaman yang dibuka di atas tab app (Assets, detail koin): masuk dari kanan, keluar ke kanan. */
const PUSHED_OPTIONS = { animation: 'slide_from_right' } as const;

/** Lama layar lama memudar sebelum login/logout menukar layar, dan lama layar baru muncul (ms). */
const SWAP_OUT_MS = 200;
const SWAP_IN_MS = 260;

export default function RootLayout() {
  return (
    // Satu jam untuk semua efek Skia yang terus bergerak (latar portal, glow kartu, juga di Sheet).
    <EffectClockProvider>
      <AppProviders>
        <RootNavigator />
      </AppProviders>
    </EffectClockProvider>
  );
}

function RootNavigator() {
  const { status } = useSession();
  const { done: onboarded } = useOnboarding();
  // Sesi tersimpan dan penanda pengenalan sudah terbaca: layar pertama bisa ditentukan.
  const ready = status !== 'restoring' && onboarded !== undefined;
  // Status terbaru untuk leaveIntro (dibaca saat intro pergi, bukan saat render).
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const [intro, setIntro] = useState<{ stage: IntroStage; holdLogo: boolean }>({
    stage: 'intro',
    holdLogo: false,
  });
  const leaveIntro = useCallback((logoDone: boolean) => {
    // Logo intro ditahan hanya kalau layar login ada di bawahnya (salinannya identik) dan logonya
    // sudah utuh. Dilewati sebelum itu: logo intro memudar biasa ke logo login.
    const holdLogo = logoDone && statusRef.current === 'signedOut';
    setIntro((cur) => (cur.stage === 'intro' ? { stage: 'leaving', holdLogo } : cur));
  }, []);
  const endIntro = useCallback(() => setIntro((cur) => ({ ...cur, stage: 'app' })), []);
  const { stage, holdLogo } = intro;
  // Latar portal sudah tampil di layar; intro menunggu ini (lihat `canStart` di IntroSplash).
  const [backdropShown, setBackdropShown] = useState(false);
  const onBackdropShown = useCallback(() => setBackdropShown(true), []);
  // Selama intro isi app tertutup, jadi animasinya (glow kartu dll.) dijeda.
  const introHidden = useSharedValue(stage === 'intro');
  useEffect(() => {
    introHidden.set(stage === 'intro');
  }, [stage, introHidden]);

  // Cincin portal tumbuh dari titik jatuhnya tetes intro (digerakkan IntroSplash). Kalau intro sudah
  // dilepas sebelum cincinnya utuh (mis. app sempat ke background saat intro memudar), selesaikan di sini.
  const ringGrow = useSharedValue(0);
  useEffect(() => {
    if (stage === 'app' && ringGrow.get() < 1) {
      ringGrow.set(withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) }));
    }
  }, [stage, ringGrow]);

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      {/* Belum login: cincin portal tetap membingkai logo (layar login melanjutkan intro). */}
      <Backdrop
        focus={stage === 'intro' || status !== 'signedIn' ? 'intro' : 'app'}
        grow={ringGrow}
        onReady={onBackdropShown}
      />

      <ThemeProvider value={NAV_THEME}>
        <IntroStageContext.Provider value={stage}>
          <IntroHoldsLogoContext.Provider value={holdLogo}>
            <ContentHiddenContext.Provider value={introHidden}>
              {/* Navigator dipasang setelah sesi tersimpan terbaca (masih tertutup intro), supaya
                  layar pertama langsung benar: login atau tab app. */}
              {ready && (
                <AppStack target={status !== 'signedIn' ? 'login' : onboarded ? 'app' : 'onboarding'} />
              )}
            </ContentHiddenContext.Provider>
          </IntroHoldsLogoContext.Provider>
        </IntroStageContext.Provider>
      </ThemeProvider>

      {/* Layar pembuka di atas segalanya; app sudah ter-render di bawahnya. */}
      {stage !== 'app' && (
        <IntroSplash
          leaving={stage === 'leaving'}
          holdLogo={holdLogo}
          canStart={backdropShown && ready}
          ringGrow={ringGrow}
          onLeave={leaveIntro}
          onDone={endIntro}
        />
      )}
    </View>
  );
}

type Target = 'login' | 'onboarding' | 'app';

/**
 * Layar login, pengenalan, atau tab app (Stack.Protected). Saat berganti, layar lama memudar dulu, baru
 * penjaganya ditukar, lalu layar baru muncul. Kalau penjaga langsung mengikuti sesi, layar lama
 * hilang seketika: expo-router mengosongkannya sebelum animasi native sempat berjalan.
 */
function AppStack({ target }: { target: Target }) {
  // Layar yang sedang ditampilkan; menyusul `target` setelah layar lama selesai memudar.
  const [shown, setShown] = useState(target);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (shown === target) {
      opacity.set(withTiming(1, { duration: SWAP_IN_MS, easing: Easing.out(Easing.quad) }));
      return;
    }
    opacity.set(withTiming(0, { duration: SWAP_OUT_MS, easing: Easing.out(Easing.quad) }));
    const timer = setTimeout(() => setShown(target), SWAP_OUT_MS);
    return () => clearTimeout(timer);
  }, [target, shown, opacity]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    // Selama berganti, layar lama tidak bisa disentuh (mis. tombol login yang sudah aktif lagi).
    <Animated.View style={[s.fill, fade]} pointerEvents={shown === target ? 'auto' : 'none'}>
      <Stack screenOptions={SCREEN_OPTIONS}>
        <Stack.Protected guard={shown === 'login'}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={shown === 'onboarding'}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={shown === 'app'}>
          <Stack.Screen name="(tabs)" />
          {/* Satu salinan per halaman (Assets, satu koin, atau satu struk): ketukan ganda tidak membuka dua kali. */}
          <Stack.Screen name="assets/index" options={PUSHED_OPTIONS} dangerouslySingular />
          <Stack.Screen name="my-store" options={PUSHED_OPTIONS} dangerouslySingular />
          <Stack.Screen name="stores" options={PUSHED_OPTIONS} dangerouslySingular />
          <Stack.Screen name="assets/[id]" options={PUSHED_OPTIONS} dangerouslySingular />
          <Stack.Screen name="history/[signature]" options={PUSHED_OPTIONS} dangerouslySingular />
        </Stack.Protected>
      </Stack>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
});
