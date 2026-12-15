import React, { useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PushedScreen } from '../components/PushedScreen';
import { friendlyError } from '../errors';
import { confirm } from '../haptics';
import { useNameField } from '../profile';
import { useSession } from '../session';
import {
  currentPlace,
  loadMyStore,
  mapsUrl,
  removeStore,
  saveStore,
  STORE_TYPES,
  type ListedStore,
  type StoreInfo,
  type StoreType,
} from '../stores';
import { Button, Card, Chip, ErrorBanner, Segmented, SectionLabel, Sheet, colors, styles } from '../ui';

/** Halaman "My store": merchant mendaftarkan tokonya dan mengatur buka/tutup. */
export function MyStoreScreen() {
  const { session } = useSession();
  const wallet = session?.publicKey.toBase58() ?? '';
  const mine = useQuery({ queryKey: ['my-store', wallet], queryFn: () => loadMyStore(wallet), enabled: !!wallet });

  return (
    <PushedScreen title="My store" onRefresh={mine.refetch}>
      {mine.data !== undefined ? (
        <StoreForm key={wallet} wallet={wallet} saved={mine.data} />
      ) : mine.error ? (
        <>
          <ErrorBanner message={friendlyError(mine.error)} />
          <Button title="Try again" variant="secondary" onPress={() => void mine.refetch()} />
        </>
      ) : (
        <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />
      )}
    </PushedScreen>
  );
}

function StoreForm({ wallet, saved }: { wallet: string; saved: ListedStore | null }) {
  const { signText } = useSession();
  const client = useQueryClient();
  const { name: profileName } = useNameField();
  const [name, setName] = useState(saved?.name ?? profileName ?? '');
  const [type, setType] = useState<StoreType>(saved?.type ?? 'food');
  const [address, setAddress] = useState(saved?.address ?? '');
  const [place, setPlace] = useState(saved ? { lat: saved.lat, lng: saved.lng } : null);
  const [openDraft, setOpenDraft] = useState(true);
  const open = saved ? saved.open : openDraft;
  const [busy, setBusy] = useState<'save' | 'open' | 'location' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const complete = !!name.trim() && !!address.trim() && !!place;

  /** Satu aksi dalam satu waktu; galatnya tampil di bawah tombol. */
  async function run(kind: NonNullable<typeof busy>, action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    setDone(false);
    try {
      await action();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  function publish(store: ListedStore | null) {
    client.setQueryData(['my-store', wallet], store);
    void client.invalidateQueries({ queryKey: ['stores'] });
  }

  async function send(store: StoreInfo) {
    publish(await saveStore(wallet, store, signText));
    confirm();
  }

  const save = () =>
    run('save', async () => {
      if (!place) return;
      await send({ name, type, address, open, ...place });
      setDone(true);
    });

  // Sudah terdaftar: buka/tutup langsung terkirim, memakai isian yang tersimpan (bukan yang sedang diketik).
  const changeOpen = (value: 'open' | 'closed') => {
    const next = value === 'open';
    if (!saved) return setOpenDraft(next);
    if (next !== saved.open && !busy) void run('open', () => send({ ...saved, open: next }));
  };

  return (
    <>
      <Card style={{ gap: 12 }}>
        <Text style={styles.label}>{saved ? 'Your store right now' : 'Start as'}</Text>
        <Segmented
          options={[
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Closed' },
          ]}
          value={open ? 'open' : 'closed'}
          onChange={changeOpen}
        />
        <Text style={s.note}>
          {busy === 'open'
            ? 'Updating…'
            : saved
              ? `Buyers see “${saved.open ? 'Open' : 'Closed'}” in Nearby merchants.`
              : 'You can switch this any time after listing.'}
        </Text>
      </Card>

      <Card style={{ gap: 14 }}>
        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Store name</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder="Your store’s name"
            placeholderTextColor={colors.faint}
            accessibilityLabel="Store name"
          />
        </View>
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>What you sell</Text>
          <View style={s.types}>
            {STORE_TYPES.map((t) => (
              <Chip key={t.id} label={t.label} filled={t.id === type} onPress={() => setType(t.id)} />
            ))}
          </View>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Address</Text>
          <TextInput
            style={styles.input}
            value={address}
            onChangeText={setAddress}
            maxLength={120}
            placeholder="Street, building, city"
            placeholderTextColor={colors.faint}
            accessibilityLabel="Store address"
          />
        </View>
      </Card>

      <SectionLabel>Location</SectionLabel>
      <Card style={{ gap: 10 }}>
        <Text style={s.note}>
          {place
            ? `Set to ${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`
            : 'Stand at your store, then add where it is.'}
        </Text>
        <Button
          title={place ? 'Update to where I am now' : 'Use my current location'}
          variant="secondary"
          loading={busy === 'location'}
          disabled={!!busy}
          onPress={() => void run('location', async () => setPlace(await currentPlace()))}
        />
        {place ? (
          <Button title="Check on map ↗" variant="ghost" onPress={() => Linking.openURL(mapsUrl(place)).catch(() => {})} />
        ) : null}
      </Card>

      <Text style={s.note}>
        Everyone using Tapdrop can see your store’s name, type, address and location.
        {saved ? '' : ' Your wallet will ask you to sign a message to list it. Signing moves no money.'}
      </Text>
      <ErrorBanner message={error} />
      {done ? <Text style={s.done}>Saved. Buyers can see it now.</Text> : null}
      <Button
        title={saved ? 'Save changes' : 'List my store'}
        onPress={() => void save()}
        loading={busy === 'save'}
        disabled={!complete || !!busy}
      />
      {saved ? (
        <Button title="Remove my store" variant="ghost" onPress={() => setConfirmRemove(true)} disabled={!!busy} />
      ) : null}

      <Sheet visible={confirmRemove} onClose={() => setConfirmRemove(false)}>
        <Text style={styles.title}>Remove your store?</Text>
        <Text style={styles.subtitle}>It disappears from Nearby merchants. You can list it again later.</Text>
        <View style={{ gap: 4, marginTop: 4 }}>
          <Button
            title="Remove store"
            variant="danger"
            onPress={() => {
              setConfirmRemove(false);
              if (saved) {
                void run('remove', async () => {
                  await removeStore(wallet, saved, signText);
                  publish(null);
                });
              }
            }}
          />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirmRemove(false)} />
        </View>
      </Sheet>
    </>
  );
}

const s = StyleSheet.create({
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  done: { color: colors.text, fontSize: 13, textAlign: 'center' },
});
