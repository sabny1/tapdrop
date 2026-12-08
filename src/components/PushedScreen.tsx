import React, { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, styles } from '../ui';

/** Kembali ke layar sebelumnya; kalau dibuka langsung (deep link), ke tab `fallback`. */
function goBack(fallback: BackTarget) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

/** Tab tujuan tombol kembali kalau tidak ada layar sebelumnya. */
type BackTarget = '/profile' | '/history';

/**
 * Wadah layar yang dibuka di atas tab app (mis. Assets): header dengan tombol kembali dan judul, isi
 * yang bisa digulir, dan tarik ke bawah untuk `onRefresh`. Latar portal tetap terlihat di belakangnya.
 */
export function PushedScreen(props: {
  title: React.ReactNode;
  right?: React.ReactNode;
  /** Tab tujuan kalau layar ini dibuka langsung (deep link); default Profile. */
  backTo?: BackTarget;
  onRefresh?: () => Promise<unknown>;
  children: React.ReactNode;
}) {
  const { onRefresh, backTo = '/profile' } = props;
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } catch {
      // Layar menampilkan error-nya sendiri.
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh]);

  return (
    <View style={s.fill}>
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={() => goBack(backTo)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [s.back, pressed && { backgroundColor: colors.pressed }]}
        >
          <Text style={s.backIcon}>‹</Text>
        </Pressable>
        <View style={s.title}>
          {typeof props.title === 'string' ? (
            <Text style={s.titleText} numberOfLines={1} accessibilityRole="header">
              {props.title}
            </Text>
          ) : (
            props.title
          )}
        </View>
        {props.right}
      </View>
      <ScrollView
        contentContainerStyle={[styles.screen, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[colors.text]}
              progressBackgroundColor="#1C1C21"
              tintColor={colors.text}
            />
          ) : undefined
        }
      >
        {props.children}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backIcon: { color: colors.text, fontSize: 30, lineHeight: 32, marginTop: -3, marginLeft: -2 },
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleText: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, flexShrink: 1 },
});
