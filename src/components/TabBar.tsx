import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { tick } from '../haptics';
import { NfcGlyph, colors } from '../ui';

// Tab bar: kapsul kaca yang mengambang di atas konten, dengan sorotan yang bergeser ke tab aktif.

export const TAB_BAR_HEIGHT = 64;
/** Jarak tab bar dari tepi bawah area aman. */
export const TAB_BAR_GAP = 10;
/** Padding dalam kapsul, juga jarak sorotan ke tepinya. */
export const TAB_BAR_PAD = 5;

/** Ruang bawah yang harus dikosongkan konten supaya tidak tertutup tab bar. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + TAB_BAR_GAP + insets.bottom + 14;
}

/**
 * Tinggi keyboard (dp) di atas navigation bar; 0 = tertutup (atau keyboard mengambang). Dengan
 * edge-to-edge (Android 15) jendela app tidak mengecil saat keyboard muncul, jadi layar sendiri
 * yang harus memberi ruang (lihat TabScreen).
 */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    // keyboardDidShow dikirim ulang kalau tingginya berubah (mis. panel emoji dibuka).
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(Math.max(0, e.endCoordinates.height)));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/** Sorotan tab aktif. `position` = indeks tab (pecahan selama animasi geser). */
export function TabIndicator({ position, itemWidth }: { position: SharedValue<number>; itemWidth: number }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: position.value * itemWidth }] }));
  if (itemWidth <= 0) return null;
  return <Animated.View pointerEvents="none" style={[s.indicator, { width: itemWidth }, style]} />;
}

export type TabIconName = 'pay' | 'receive' | 'history' | 'profile';

/** Ikon tab dari View biasa, serasi dengan ikon lain di app (garis 2 dp). */
export function TabIcon({ name, color }: { name: TabIconName; color: string }) {
  switch (name) {
    case 'pay':
      return (
        <View style={s.icon}>
          <NfcGlyph size={26} color={color} />
        </View>
      );
    case 'receive':
      return (
        <View style={s.icon}>
          {/* Panah turun masuk ke baki. */}
          <View style={[s.receiveShaft, { backgroundColor: color }]} />
          <View style={[s.receiveHead, { borderColor: color }]} />
          <View style={[s.receiveTray, { borderColor: color }]} />
        </View>
      );
    case 'history':
      return (
        <View style={s.icon}>
          {/* Jam: jarum menit ke angka 12, jarum jam ke angka 3. */}
          <View style={[s.clockFace, { borderColor: color }]}>
            <View style={[s.clockMinute, { backgroundColor: color }]} />
            <View style={[s.clockHour, { backgroundColor: color }]} />
          </View>
        </View>
      );
    case 'profile':
      return (
        <View style={s.icon}>
          <View style={[s.profileHead, { borderColor: color }]} />
          <View style={[s.profileBody, { borderColor: color }]} />
        </View>
      );
  }
}

type TabButtonProps = TabTriggerSlotProps & {
  index: number;
  icon: TabIconName;
  label: string;
  position: SharedValue<number>;
  /** Tampilkan tab ini sekarang juga (UI thread); navigasinya menyusul lewat onPress TabTrigger. */
  onSelect: (index: number) => void;
};

/**
 * Tombol tab untuk <TabTrigger asChild>. Isinya digambar dua lapis (abu dan putih); lapisan
 * putih memudar mengikuti posisi sorotan, jadi warnanya berganti bersamaan dengan sorotan bergeser.
 */
export function TabButton(props: TabButtonProps) {
  // href/style dari TabTrigger tidak dipakai (gaya sendiri). ref juga tidak diteruskan: pindah tab
  // lewat onPress, dan tipe ref expo-router tidak cocok dengan tipe ref Pressable di RN 0.88.
  const { isFocused, href: _href, style: _style, ref: _ref, index, icon, label, position, onSelect, onPress, ...rest } = props;
  const active = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - Math.abs(position.value - index)) }));
  return (
    <Pressable
      {...rest}
      onPress={(e) => {
        // isFocused sama dengan yang dipakai TabTrigger untuk memutuskan pindah tab, jadi tampilan dan
        // navigasi selalu sepakat (tab yang menurut React sedang aktif tidak dinavigasi lagi).
        if (!isFocused) {
          tick();
          onSelect(index);
        }
        onPress?.(e);
      }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!isFocused }}
      style={({ pressed }) => [s.item, pressed && !isFocused && { opacity: 0.7 }]}
    >
      <View style={s.content}>
        <TabIcon name={icon} color={colors.muted} />
        <Text style={[s.label, { color: colors.muted }]}>{label}</Text>
      </View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.content, active]}>
        <TabIcon name={icon} color={colors.text} />
        <Text style={[s.label, { color: colors.text }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const STROKE = 2;

const s = StyleSheet.create({
  indicator: {
    position: 'absolute',
    top: TAB_BAR_PAD,
    bottom: TAB_BAR_PAD,
    left: TAB_BAR_PAD,
    borderRadius: TAB_BAR_HEIGHT / 2,
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  item: { flex: 1, alignSelf: 'stretch', justifyContent: 'center' },
  content: { alignItems: 'center', justifyContent: 'center', gap: 3 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  icon: { width: 26, height: 24, alignItems: 'center', justifyContent: 'center' },
  receiveShaft: { position: 'absolute', top: 1, width: STROKE, height: 13, borderRadius: 1 },
  receiveHead: {
    position: 'absolute',
    top: 6,
    width: 9,
    height: 9,
    borderRightWidth: STROKE,
    borderBottomWidth: STROKE,
    transform: [{ rotate: '45deg' }],
  },
  receiveTray: {
    position: 'absolute',
    bottom: 1,
    width: 20,
    height: 8,
    borderWidth: STROKE,
    borderTopWidth: 0,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  // Jarum diposisikan di dalam bingkai (16 × 16 dp di dalam garis tepi), pusatnya di (8, 8).
  clockFace: { width: 20, height: 20, borderRadius: 10, borderWidth: STROKE },
  clockMinute: { position: 'absolute', left: 7, top: 3, width: STROKE, height: 6, borderRadius: 1 },
  clockHour: { position: 'absolute', left: 7, top: 7, width: 5, height: STROKE, borderRadius: 1 },
  profileHead: { width: 10, height: 10, borderRadius: 5, borderWidth: STROKE, marginBottom: 2 },
  profileBody: {
    width: 18,
    height: 8,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
  },
});
