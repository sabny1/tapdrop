import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { IntroSplash } from './src/IntroSplash';
import { PullToRefreshContext, type RefreshFn } from './src/pullToRefresh';
import { BuyerScreen } from './src/screens/BuyerScreen';
import { MerchantScreen } from './src/screens/MerchantScreen';
import { Backdrop, LogoBadge, Segmented, colors } from './src/ui';

type Mode = 'buyer' | 'merchant';
/** intro: layar pembuka; leaving: intro memudar sementara app muncul; app: intro sudah dilepas. */
type Stage = 'intro' | 'leaving' | 'app';

const TOP_INSET = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 24) : 48;

export default function App() {
  const [mode, setMode] = useState<Mode>('buyer');
  const [stage, setStage] = useState<Stage>('intro');
  const leaveIntro = useCallback(() => setStage((st) => (st === 'intro' ? 'leaving' : st)), []);
  const endIntro = useCallback(() => setStage('app'), []);

  // Isi app sudah ter-render di bawah intro tapi disembunyikan; muncul saat intro memudar.
  const shown = useSharedValue(0);
  useEffect(() => {
    if (stage !== 'intro') shown.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [stage, shown]);
  const contentStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * 16 }],
  }));

  // Tarik ke bawah: jalankan fungsi refresh milik layar yang sedang tampil (kalau ada).
  const [refreshFn, setRefreshFn] = useState<RefreshFn | null>(null);
  const registerRefresh = useCallback((fn: RefreshFn | null) => setRefreshFn(() => fn), []);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    if (!refreshFn) return;
    setRefreshing(true);
    try {
      await refreshFn();
    } catch {
      // Layar menampilkan error-nya sendiri.
    } finally {
      setRefreshing(false);
    }
  }, [refreshFn]);

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <Backdrop focus={stage === 'intro' ? 'intro' : 'app'} />

      <Animated.View style={[s.content, contentStyle]} pointerEvents={stage === 'intro' ? 'none' : 'auto'}>
        <View style={s.header}>
          <View style={s.brandRow}>
            <LogoBadge size={30} />
            <Text style={s.brand}>Tapdrop</Text>
          </View>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'buyer', label: 'Pay' },
              { value: 'merchant', label: 'Receive' },
            ]}
          />
        </View>

        <PullToRefreshContext.Provider value={registerRefresh}>
          <ScrollView
            key={mode}
            contentContainerStyle={{ flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                // Selalu dipasang (melepasnya akan me-remount layar); cukup dimatikan.
                enabled={!!refreshFn || refreshing}
                refreshing={refreshing}
                onRefresh={onRefresh}
                // Android: lingkaran gelap + panah putih, serasi dengan tema; iOS: tintColor.
                colors={[colors.text]}
                progressBackgroundColor="#1C1C21"
                tintColor={colors.text}
              />
            }
          >
            {mode === 'buyer' ? <BuyerScreen /> : <MerchantScreen />}
          </ScrollView>
        </PullToRefreshContext.Provider>
      </Animated.View>

      {/* Layar pembuka di atas segalanya; app sudah ter-render di bawahnya. */}
      {stage !== 'app' && <IntroSplash leaving={stage === 'leaving'} onLeave={leaveIntro} onDone={endIntro} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1, paddingTop: TOP_INSET },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
});
