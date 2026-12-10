import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TokenLogo } from '../components/TokenLogo';
import { CURRENCIES, useCurrency } from '../currency';
import { useIntroStage } from '../introStage';
import { askPermissions } from '../permissions';
import { JUPITER_LOGO } from '../jupiterLogo';
import { useNameField, useOnboarding } from '../profile';
import { Arrow, BigAmount, Button, Card, Chip, TapTarget, colors, styles } from '../ui';

const SLIDES = [
  {
    title: 'Tap or scan to pay',
    text: 'Hold your phone to the merchant’s phone, or scan the code on their screen.',
  },
  {
    title: 'Pay with the token you have',
    text: 'Use SOL, SKR, JUP and more. The merchant always receives USDC.',
  },
  {
    title: 'Your phone takes payments too',
    text: 'Type a price in your own currency on Receive. No card reader needed.',
  },
];

const SKR_LOGO = require('../../assets/skr-logo.png');

function Art({ index }: { index: number }) {
  if (index === 0) return <TapTarget active label="" size={120} />;
  if (index === 1) {
    return (
      <View style={s.tokens}>
        <View style={s.paying}>
          <TokenLogo uri={null} symbol="SOL" size={56} />
          <View style={s.skr} accessible accessibilityLabel="SKR">
            <Image source={SKR_LOGO} resizeMode="contain" style={{ width: 28, height: 34 }} />
          </View>
          <TokenLogo uri={null} symbol="JUP" size={56} svg={JUPITER_LOGO} />
        </View>
        <Arrow down color={colors.muted} size={28} />
        <TokenLogo uri={null} symbol="USDC" size={88} />
      </View>
    );
  }
  // Contoh tagihan yang jelas cuma gambar: QR di sini disangka kode yang harus di-scan.
  return (
    <Card style={s.charge}>
      <Text style={styles.label}>Demo Coffee</Text>
      <BigAmount value="4.5" unit="USDC" />
      <Chip label="● Ready to tap" filled style={{ alignSelf: 'center' }} />
    </Card>
  );
}

/**
 * Sekali setelah wallet pertama kali tersambung: tiga slide tentang Tapdrop, lalu pengaturan awal (nama dan mata
 * uang, keduanya bisa diubah lagi di Profile). Selesai: izin kamera dan notifikasi diminta, lalu tab app.
 */
export function OnboardingScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { finish } = useOnboarding();
  const { currency, setCurrency } = useCurrency();
  const { draft, setDraft, save } = useNameField();
  const [page, setPage] = useState(0);
  const [setup, setSetup] = useState(false);
  const pager = useRef<ScrollViewInstance>(null);

  // App yang dibuka lagi sebelum pengenalan selesai memutar intro di atas halaman ini. Intro tembus pandang,
  // jadi halaman ini disembunyikan dulu dan baru muncul saat intro memudar (sama seperti tab app).
  const stage = useIntroStage();
  const shown = useSharedValue(0);
  useEffect(() => {
    if (stage !== 'intro') shown.set(withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [stage, shown]);
  const entrance = useAnimatedStyle(() => ({ opacity: shown.get() }));

  // Back Android: mundur satu langkah; di slide pertama dibiarkan (keluar app).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (setup) {
        setSetup(false);
        return true;
      }
      if (page === 0) return false;
      pager.current?.scrollTo({ x: (page - 1) * width, animated: true });
      setPage(page - 1);
      return true;
    });
    return () => sub.remove();
  }, [setup, page, width]);

  function next() {
    if (page === SLIDES.length - 1) {
      setSetup(true);
      return;
    }
    pager.current?.scrollTo({ x: (page + 1) * width, animated: true });
    setPage(page + 1);
  }

  function start() {
    save();
    finish();
    void askPermissions();
  }

  const padding = { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 };

  if (setup) {
    return (
      <Animated.View style={[s.fill, padding, entrance]}>
        <ScrollView contentContainerStyle={s.setup} keyboardShouldPersistTaps="handled">
          <Text style={styles.heroLeft}>Set up Tapdrop</Text>
          <Text style={styles.subtitle}>You can change both later in Profile.</Text>
          <Card style={{ gap: 10 }}>
            <Text style={styles.value}>Your name or store name</Text>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              onEndEditing={save}
              maxLength={40}
              placeholder="e.g. Demo Coffee"
              placeholderTextColor={colors.faint}
              accessibilityLabel="Your name or store name"
              returnKeyType="done"
            />
            <Text style={styles.label}>Shown to people who pay you.</Text>
          </Card>
          <Card style={{ gap: 12 }}>
            <Text style={styles.value}>Local currency</Text>
            <View style={s.chips}>
              {CURRENCIES.map((code) => (
                <Chip key={code} label={code.toUpperCase()} filled={code === currency} onPress={() => setCurrency(code)} />
              ))}
            </View>
            <Text style={styles.label}>Prices show in this currency. Payments are always in USDC.</Text>
          </Card>
        </ScrollView>
        <View style={s.footer}>
          <Button title="Start using Tapdrop" onPress={start} />
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View style={[s.fill, padding, entrance]}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {SLIDES.map((slide, i) => (
          <View key={slide.title} style={[s.slide, { width }]}>
            <View style={s.art}>
              <Art index={i} />
            </View>
            <Text style={styles.hero}>{slide.title}</Text>
            <Text style={[styles.subtitle, { textAlign: 'center' }]}>{slide.text}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={s.footer}>
        <View style={s.dots} accessibilityLabel={`Slide ${page + 1} of ${SLIDES.length}`}>
          {SLIDES.map((slide, i) => (
            <View key={slide.title} style={[s.dot, i === page && s.dotOn]} />
          ))}
        </View>
        <Button title={page === SLIDES.length - 1 ? 'Set up' : 'Next'} onPress={next} />
        <Button title="Skip" variant="ghost" onPress={() => setSetup(true)} />
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  slide: { alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 28 },
  art: { height: 300, alignItems: 'center', justifyContent: 'center' },
  tokens: { alignItems: 'center', gap: 18 },
  paying: { flexDirection: 'row', gap: 14 },
  skr: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#0E0E14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  charge: { width: 250, alignItems: 'center', gap: 14, paddingVertical: 24 },
  footer: { paddingHorizontal: 20, gap: 8 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.borderStrong },
  dotOn: { width: 24, backgroundColor: colors.ink },
  setup: { paddingHorizontal: 20, gap: 14, paddingBottom: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
