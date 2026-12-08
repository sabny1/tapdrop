import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { router, type Href } from 'expo-router';
import { TabSlot, type TabsDescriptor, type TabsSlotRenderOptions } from 'expo-router/ui';
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { ContentHiddenContext } from '../effects/EffectClock';
import { useIntroStage } from '../introStage';

/** Tab yang dibuka memudar masuk selama ini; tab yang ditinggal langsung hilang. */
const FADE_IN = { duration: 140, easing: Easing.out(Easing.quad) };
/** Pegas sorotan tab bar yang bergeser ke tab yang dibuka. */
const SLIDE = { damping: 20, stiffness: 240, mass: 0.7 };
/** Tab yang ditekan tapi belum muncul di state navigasi setelah selama ini dianggap batal (ms). */
const PRESS_PENDING_MS = 1500;
/** Jeda setelah app tampil sebelum tab lain dipasang diam-diam di belakang (ms). */
const PRELOAD_DELAY_MS = 1200;
/** Paling lama menunggu JS thread lengang sebelum tetap memasang tab lain (ms). */
const PRELOAD_IDLE_TIMEOUT_MS = 2000;

/**
 * Tab yang tampil, diatur di UI thread. Pindah tab lewat navigasi (expo-router) baru selesai setelah
 * antrean routing dan render ulang React, kira-kira 200 ms di build dev; tampilan tidak menunggu itu:
 * tab, pudarnya, sorotan tab bar, dan tab mana yang bisa disentuh langsung berganti saat tombol tab
 * dilepas. State navigasi menyusul sendiri.
 */
export type TabSelection = {
  /** Indeks tab yang sedang tampil. */
  selected: SharedValue<number>;
  /** Pudar masuk tab yang sedang tampil, 0..1. */
  fade: SharedValue<number>;
  /** Posisi sorotan tab bar (pecahan selama bergeser). */
  position: SharedValue<number>;
  /** Tombol tab `index` ditekan (sebelum navigasinya dijalankan). */
  select: (index: number) => void;
  /** Tab `index` sudah terpasang (TabScene-nya ada), jadi bisa langsung ditampilkan. */
  isMounted: (index: number) => boolean;
  /** Dipanggil TabScene saat dipasang (true) dan dilepas (false). */
  setMounted: (index: number, mounted: boolean) => void;
};

/** Satu tab: nama route-nya di navigator tab, dan alamatnya. */
export type TabRoute = { name: string; href: Href };

function moveHighlight(position: SharedValue<number>, index: number) {
  'worklet';
  position.set(withSpring(index, SLIDE));
}

function showTab(selected: SharedValue<number>, fade: SharedValue<number>, position: SharedValue<number>, index: number) {
  'worklet';
  if (selected.get() === index) return;
  selected.set(index);
  fade.set(0);
  fade.set(withTiming(1, FADE_IN));
  position.set(withSpring(index, SLIDE));
}

/** @param index tab yang aktif menurut state navigasi */
export function useTabSelection(index: number): TabSelection {
  const selected = useSharedValue(index);
  const fade = useSharedValue(1);
  const position = useSharedValue(index);
  // Tab terakhir yang ditekan dan belum terlihat di state navigasi.
  const pending = useRef<{ index: number; at: number } | null>(null);
  // Bit per tab yang TabScene-nya sedang terpasang.
  const mounted = useRef(0);

  const isMounted = useCallback((tab: number) => (mounted.current & (1 << tab)) !== 0, []);
  const setMounted = useCallback((tab: number, on: boolean) => {
    mounted.current = on ? mounted.current | (1 << tab) : mounted.current & ~(1 << tab);
  }, []);

  const select = useCallback(
    (next: number) => {
      pending.current = { index: next, at: performance.now() };
      // Tab yang belum pernah dipasang belum bisa ditampilkan: tab sekarang tetap tampil (bukan layar
      // kosong) dan cuma sorotan tab bar yang bergeser. Tab barunya tampil (memudar masuk) lewat efek
      // di bawah, begitu navigasinya selesai dan tab itu terpasang.
      if (isMounted(next)) scheduleOnUI(showTab, selected, fade, position, next);
      else scheduleOnUI(moveHighlight, position, next);
    },
    [selected, fade, position, isMounted],
  );

  // State navigasi berubah (dari tab bar, link, atau tombol back): samakan tampilan. Saat tab ditekan
  // cepat beruntun, state antara (tab yang sudah dilewati) diabaikan supaya tampilan tidak bolak-balik.
  useLayoutEffect(() => {
    const press = pending.current;
    if (press && press.index !== index && performance.now() - press.at < PRESS_PENDING_MS) return;
    pending.current = null;
    scheduleOnUI(showTab, selected, fade, position, index);
  }, [index, selected, fade, position]);

  return useMemo(
    () => ({ selected, fade, position, select, isMounted, setMounted }),
    [selected, fade, position, select, isMounted, setMounted],
  );
}

/**
 * Pengganti <TabSlot> supaya pindah tab ringan dan cepat:
 * - TabSlot bawaan melepas tampilan native tab yang ditinggal (react-native-screens) lalu
 *   memasangnya lagi setiap tab itu dibuka, termasuk kanvas Skia glow kartunya; itu yang berat.
 *   Di sini tab yang sudah dipasang tetap terpasang: yang tidak tampil cuma transparan, tidak bisa
 *   disentuh, disembunyikan dari pembaca layar, dan animasinya dijeda (ContentHiddenContext).
 * - Tampilan tab mengikuti `selection` (UI thread), bukan render React, jadi langsung berganti:
 *   tab lama hilang, tab baru memudar masuk 140 ms. Tidak ada dua tab yang digambar bertumpuk, dan
 *   tidak ada zIndex (wadah TabSlot bisa diratakan Fabric, sehingga zIndex tab bisa naik melewati
 *   tab bar dan menelan tap-nya).
 * - Tab lain dipasang di belakang sesaat setelah app tampil, jadi kunjungan pertama pun instan.
 *
 * Tab dikenali dari nama route-nya (urutan `tabs` = urutan tombol tab bar), bukan dari urutannya di
 * state navigasi: expo-router menambahkan route tab ke state dalam urutan pertama kali dikunjungi.
 */
export function AnimatedTabSlot(props: {
  style?: StyleProp<ViewStyle>;
  selection: TabSelection;
  /** Semua tab, dalam urutan yang sama dengan indeks `selection` dan tombol tab bar. */
  tabs: readonly TabRoute[];
}) {
  const { style, selection, tabs } = props;
  const stage = useIntroStage();
  const [preload, setPreload] = useState(false);
  useEffect(() => {
    if (stage !== 'app' || preload) return;
    let idle: number | null = null;
    const timer = setTimeout(() => {
      // Tunggu JS thread lengang dulu (mis. selesai merespons tap), supaya tidak terasa tersendat.
      idle = requestIdleCallback(
        () => {
          setPreload(true);
          // Tab yang belum pernah dibuka belum ada di state navigasi, jadi belum bisa dipasang:
          // prefetch menambahkannya (tanpa pindah tab), lalu renderFn memasangnya tersembunyi.
          tabs.forEach((tab, i) => {
            if (!selection.isMounted(i)) router.prefetch(tab.href);
          });
        },
        { timeout: PRELOAD_IDLE_TIMEOUT_MS },
      );
    }, PRELOAD_DELAY_MS);
    return () => {
      clearTimeout(timer);
      if (idle !== null) cancelIdleCallback(idle);
    };
  }, [stage, preload, tabs, selection]);

  const renderFn = useCallback(
    (descriptor: TabsDescriptor, { isFocused, loaded }: TabsSlotRenderOptions) => {
      const index = tabs.findIndex((tab) => tab.name === descriptor.route.name);
      if (index < 0) return null;
      const { lazy = true, unmountOnBlur } = descriptor.options;
      if (unmountOnBlur && !isFocused) return null;
      if (lazy && !loaded && !isFocused && !preload) return null;
      return (
        <TabScene index={index} focused={isFocused} selection={selection}>
          {descriptor.render()}
        </TabScene>
      );
    },
    [preload, selection, tabs],
  );

  return <TabSlot style={style} detachInactiveScreens={false} renderFn={renderFn} />;
}

function TabScene(props: { index: number; focused: boolean; selection: TabSelection; children: React.ReactNode }) {
  const { index, focused, children } = props;
  const { selected, fade, setMounted } = props.selection;
  useLayoutEffect(() => {
    setMounted(index, true);
    return () => setMounted(index, false);
  }, [index, setMounted]);
  // Layar di luar sudah tersembunyi (mis. masih tertutup intro): tetap tersembunyi.
  const outerHidden = useContext(ContentHiddenContext);
  const hidden = useDerivedValue(() => outerHidden.get() || selected.get() !== index);

  // Bisa-tidaknya disentuh ikut diatur di sini (bukan prop React), supaya sentuhan selalu masuk ke
  // tab yang sedang terlihat, termasuk sebelum state navigasi menyusul.
  const fadeStyle = useAnimatedStyle(() => {
    const shown = selected.get() === index;
    return { opacity: shown ? fade.get() : 0, pointerEvents: shown ? ('auto' as const) : ('none' as const) };
  });

  return (
    <Animated.View
      collapsable={false}
      style={[StyleSheet.absoluteFill, fadeStyle]}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!focused}
    >
      <ContentHiddenContext.Provider value={hidden}>{children}</ContentHiddenContext.Provider>
    </Animated.View>
  );
}
