import React, { useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BuyerScreen } from './src/screens/BuyerScreen';
import { MerchantScreen } from './src/screens/MerchantScreen';
import { colors } from './src/ui';

type Mode = 'buyer' | 'merchant';

export default function App() {
  const [mode, setMode] = useState<Mode>('buyer');

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.tabs}>
        {(['buyer', 'merchant'] as Mode[]).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            style={[s.tab, mode === m && s.tabActive]}
          >
            <Text style={[s.tabText, mode === m && s.tabTextActive]}>
              {m === 'buyer' ? 'Pembeli' : 'Merchant'}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {mode === 'buyer' ? <BuyerScreen /> : <MerchantScreen />}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: 32 },
  tabs: {
    flexDirection: 'row',
    margin: 16,
    marginBottom: 0,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 4,
  },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: colors.accent },
  tabText: { color: colors.muted, fontWeight: '600' },
  tabTextActive: { color: colors.accentText },
});
