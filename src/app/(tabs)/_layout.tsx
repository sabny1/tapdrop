import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { TabList, TabTrigger, Tabs } from 'expo-router/ui';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedTabSlot, useTabSelection } from '../../components/AnimatedTabSlot';
import { TAB_BAR_GAP, TAB_BAR_HEIGHT, TAB_BAR_PAD, TabButton, TabIndicator, useKeyboardHeight } from '../../components/TabBar';
import { CLUSTER } from '../../config';
import { useIntroStage } from '../../introStage';
import { LogoBadge, Pill, colors } from '../../ui';

const TABS = ['/', '/receive', '/profile'] as const;

/** Tiga tab (Pay, Receive, Profile) dengan header Tapdrop di atas dan tab bar kaca di bawah. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  // Keyboard terbuka: tab bar disembunyikan (toh tertutup keyboard), konten diberi ruang oleh TabScreen.
  const keyboard = useKeyboardHeight() > 0;

  // Isi app muncul saat intro memudar (atau langsung, kalau baru login).
  const stage = useIntroStage();
  const shown = useSharedValue(0);
  useEffect(() => {
    if (stage !== 'intro') shown.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [stage, shown]);
  const entrance = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * 16 }],
  }));

  // Tab yang tampil dan sorotan tab bar berganti di UI thread begitu tombol tab dilepas; state
  // navigasi (pathname) menyusul dan dipakai untuk menyamakan, mis. saat pindah tab lewat link.
  const pathname = usePathname();
  const index = Math.max(0, TABS.indexOf(pathname as (typeof TABS)[number]));
  const tabs = useTabSelection(index);
  const [barWidth, setBarWidth] = useState(0);
  const itemWidth = barWidth > 0 ? (barWidth - 2 - TAB_BAR_PAD * 2) / TABS.length : 0;

  return (
    <Animated.View style={[s.fill, entrance]} pointerEvents={stage === 'intro' ? 'none' : 'auto'}>
      <Tabs style={s.fill}>
        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          <View style={s.brandRow}>
            <LogoBadge size={30} />
            <Text style={s.brand}>Tapdrop</Text>
          </View>
          <Pill label={CLUSTER} tone="positive" />
        </View>

        <AnimatedTabSlot style={s.fill} selection={tabs} />

        <TabList
          accessibilityRole="tablist"
          onLayout={(e) => {
            // Saat disembunyikan (display: none) lebarnya dilaporkan 0; diabaikan supaya sorotan tab
            // aktif sudah ada begitu tab bar muncul lagi.
            const width = e.nativeEvent.layout.width;
            if (width > 0) setBarWidth(width);
          }}
          style={[s.bar, { bottom: insets.bottom + TAB_BAR_GAP }, keyboard && s.hidden]}
        >
          <TabIndicator position={tabs.position} itemWidth={itemWidth} />
          <TabTrigger name="index" href="/" asChild>
            <TabButton index={0} icon="pay" label="Pay" position={tabs.position} onSelect={tabs.select} />
          </TabTrigger>
          <TabTrigger name="receive" href="/receive" asChild>
            <TabButton index={1} icon="receive" label="Receive" position={tabs.position} onSelect={tabs.select} />
          </TabTrigger>
          <TabTrigger name="profile" href="/profile" asChild>
            <TabButton index={2} icon="profile" label="Profile" position={tabs.position} onSelect={tabs.select} />
          </TabTrigger>
        </TabList>
      </Tabs>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  bar: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: TAB_BAR_HEIGHT,
    paddingHorizontal: TAB_BAR_PAD,
    alignItems: 'center',
    borderRadius: TAB_BAR_HEIGHT / 2,
    // Lebih pekat dari kartu: konten yang digulir lewat di belakangnya tetap tidak mengganggu.
    backgroundColor: 'rgba(20,20,24,0.92)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  hidden: { display: 'none' },
});
