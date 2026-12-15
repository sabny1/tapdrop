import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { PushedScreen } from '../components/PushedScreen';
import { friendlyError } from '../errors';
import { currentPlace, distanceKm, formatDistance, listStores, mapsUrl, storeTypeLabel, type Place } from '../stores';
import { Button, Card, ErrorBanner, Pill, colors, styles } from '../ui';

/** Halaman "Nearby merchants": toko terdaftar, urut dari yang paling dekat. */
export function StoresScreen() {
  // Buka/tutup bisa berubah kapan saja: dimuat ulang berkala selama halaman ini terbuka.
  const stores = useQuery({ queryKey: ['stores'], queryFn: listStores, refetchInterval: 30_000 });
  // Lokasi pembeli cuma dipakai di HP ini untuk menghitung jarak, tidak dikirim ke mana pun.
  const [here, setHere] = useState<Place | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const locate = useCallback(
    () =>
      currentPlace().then(
        (place) => {
          setHere(place);
          setLocationError(null);
        },
        (e) => setLocationError(friendlyError(e)),
      ),
    [],
  );
  useEffect(() => {
    void locate();
  }, [locate]);

  const { refetch } = stores;
  const refresh = useCallback(() => Promise.all([refetch(), locate()]), [refetch, locate]);

  const list = (stores.data ?? [])
    .map((store) => ({ ...store, km: here ? distanceKm(here, store) : null }))
    .sort((a, b) => (a.km !== null && b.km !== null ? a.km - b.km : a.name.localeCompare(b.name)));

  return (
    <PushedScreen title="Nearby merchants" onRefresh={refresh}>
      <ErrorBanner message={stores.error ? friendlyError(stores.error) : locationError} />
      {stores.isPending ? <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} /> : null}
      {stores.data && list.length === 0 ? (
        <Card>
          <Text style={styles.subtitle}>No stores yet. Merchants add theirs from Profile, under My store.</Text>
        </Card>
      ) : null}
      {list.map((store) => (
        <Card key={store.id} style={{ gap: 10 }}>
          <View style={s.top}>
            <Text style={s.name} numberOfLines={2}>
              {store.name}
            </Text>
            <Pill label={store.open ? 'Open' : 'Closed'} tone={store.open ? 'positive' : 'neutral'} />
          </View>
          <Text style={s.meta}>
            {storeTypeLabel(store.type)}
            {store.km === null ? '' : `, ${formatDistance(store.km)} away`}
          </Text>
          <Text style={s.meta}>{store.address}</Text>
          <Button
            title="Directions ↗"
            variant="secondary"
            onPress={() => Linking.openURL(mapsUrl(store)).catch(() => {})}
          />
        </Card>
      ))}
    </PushedScreen>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 13, lineHeight: 19 },
});
