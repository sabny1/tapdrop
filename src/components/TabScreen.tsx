import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PullToRefreshContext, type RefreshFn } from '../pullToRefresh';
import { colors } from '../ui';
import { useKeyboardHeight, useTabBarSpace } from './TabBar';

type TabScreenApi = {
  setFooter: (node: React.ReactNode) => void;
  scrollToTop: () => void;
};

const TabScreenContext = createContext<TabScreenApi>({ setFooter: () => {}, scrollToTop: () => {} });

/**
 * Wadah satu tab: bisa digulir, tarik ke bawah menjalankan fungsi refresh yang didaftarkan layar
 * (usePullToRefresh), dan bagian bawahnya diberi ruang untuk tab bar yang mengambang. Tombol utama
 * layar (TabFooter) dipasang tetap di atas tab bar, jadi tetap terlihat walau isinya panjang.
 */
export function TabScreen({ children }: { children: React.ReactNode }) {
  const bottomSpace = useTabBarSpace();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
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

  const [footer, setFooter] = useState<React.ReactNode>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const api = useMemo<TabScreenApi>(
    () => ({ setFooter, scrollToTop: () => scrollRef.current?.scrollTo({ y: 0, animated: false }) }),
    [],
  );

  // Android edge-to-edge: keyboard menutupi bagian bawah layar tanpa mengecilkan jendela. Area gulir
  // dipendekkan setinggi keyboard (+ navigation bar di belakangnya), lalu Android sendiri menggulir
  // input yang sedang diketik ke atas keyboard.
  const keyboardSpace = Platform.OS === 'android' && keyboard > 0 ? keyboard + insets.bottom : 0;
  // Keyboard terbuka: tombol bawah ikut disembunyikan seperti tab bar (toh tertutup keyboard).
  const showFooter = footer != null && !keyboardSpace;

  return (
    <TabScreenContext.Provider value={api}>
      <PullToRefreshContext.Provider value={registerRefresh}>
        <View style={s.fill}>
          <ScrollView
            ref={scrollRef}
            style={keyboardSpace ? { marginBottom: keyboardSpace } : undefined}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: showFooter ? 0 : bottomSpace }}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
            // Android: isi yang lanjut ke bawah tombol footer memudar di tepi bawah, bukan terpotong tajam
            // (dulu ujung atas huruf "Powered by CoinGecko API" / tombol stiker nongol di atas footer). Di RN
            // fade-nya selalu aktif, tidak ikut posisi scroll; aman karena styles.screen punya paddingBottom
            // 28 > 16, jadi saat digulir mentok isi terakhir tetap di luar pita fade. Angka 0 (bukan
            // undefined) supaya fade benar-benar mati lagi saat footer hilang (mis. keyboard terbuka).
            fadingEdgeLength={showFooter ? { start: 0, end: 16 } : 0}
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
            {children}
          </ScrollView>
          {showFooter ? <View style={[s.footer, { paddingBottom: bottomSpace }]}>{footer}</View> : null}
        </View>
      </PullToRefreshContext.Provider>
    </TabScreenContext.Provider>
  );
}

/**
 * Tombol utama layar. Tidak digambar di tempatnya, tapi oleh TabScreen tepat di atas tab bar (tidak
 * ikut digulir), jadi tetap terlihat walau isi layar lebih panjang dari layarnya.
 */
export function TabFooter({ children }: { children: React.ReactNode }) {
  const { setFooter } = useContext(TabScreenContext);
  // Tiap render mengirim isi terbaru (onPress, disabled, ...); dilepas: slotnya dikosongkan.
  useLayoutEffect(() => {
    setFooter(children);
  });
  useLayoutEffect(() => () => setFooter(null), [setFooter]);
  return null;
}

/** Gulir tab kembali ke atas setiap `page` berganti (mis. beranda -> konfirmasi bayar). */
export function useScrollTopOn(page: string) {
  const { scrollToTop } = useContext(TabScreenContext);
  useEffect(() => {
    scrollToTop();
  }, [page, scrollToTop]);
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  footer: { paddingHorizontal: 20, paddingTop: 10, gap: 10 },
});
