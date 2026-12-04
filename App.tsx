import React, { useCallback, useState } from 'react';
import { Platform, ScrollView, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { IntroSplash } from './src/IntroSplash';
import { BuyerScreen } from './src/screens/BuyerScreen';
import { MerchantScreen } from './src/screens/MerchantScreen';
import { Backdrop, LogoBadge, Segmented, colors } from './src/ui';

type Mode = 'buyer' | 'merchant';

const TOP_INSET = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 24) : 48;

export default function App() {
  const [mode, setMode] = useState<Mode>('buyer');
  const [showIntro, setShowIntro] = useState(true);
  const hideIntro = useCallback(() => setShowIntro(false), []);

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <Backdrop />

      <View style={s.header}>
        <View style={s.brandRow}>
          <LogoBadge size={30} />
          <Text style={s.brand}>TapPay</Text>
        </View>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'buyer', label: 'Bayar' },
            { value: 'merchant', label: 'Terima' },
          ]}
        />
      </View>

      <ScrollView
        key={mode}
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {mode === 'buyer' ? <BuyerScreen /> : <MerchantScreen />}
      </ScrollView>

      {/* Layar pembuka di atas segalanya; app sudah ter-render di bawahnya. */}
      {showIntro && <IntroSplash onDone={hideIntro} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: TOP_INSET },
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
