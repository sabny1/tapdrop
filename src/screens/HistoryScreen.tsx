import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { CLUSTER } from '../config';
import { useLocalRate } from '../coingecko';
import { friendlyError } from '../errors';
import { useHistory, type HistoryEntry } from '../history';
import { useHistoryNotes, type PaymentNote } from '../historyNotes';
import { clockTime, dayLabel, localMoney, usdcAmount } from '../money';
import { usePullToRefresh } from '../pullToRefresh';
import { useSession } from '../session';
import { Arrow, Button, Card, CoinGeckoCredit, ErrorBanner, SectionLabel, colors, shortAddress, styles } from '../ui';

/** Riwayat yang lebih tua dari ini dimuat ulang saat tab dibuka lagi (mis. ada bayaran masuk lewat stiker). */
const STALE_MS = 15_000;
const MINUS = '−';

/** Judul baris dan struk: nama toko yang dicatat HP ini, alamat wallet di sisi lain, atau apa yang terjadi. */
export function entryTitle(entry: HistoryEntry, note: PaymentNote | undefined): string {
  if (note?.label) return note.label;
  if (entry.counterparty) return shortAddress(entry.counterparty);
  return entry.direction === 'in' ? 'USDC received' : 'USDC sent';
}

/** Nominal dengan tanda (+ masuk, − keluar); tanpa tanda untuk transaksi gagal, karena tidak ada yang berpindah. */
export function amountText(entry: HistoryEntry): string | null {
  if (entry.amount === null) return null;
  const sign = entry.failed ? '' : entry.direction === 'in' ? '+' : MINUS;
  return `${sign}${usdcAmount(entry.amount)} USDC`;
}

/** Nilai lokal hitungan Tapdrop (kurs USDC hari ini dari CoinGecko); tidak ada untuk transaksi gagal. */
export function localText(entry: HistoryEntry, localRate: number | null, currency: string): string | null {
  if (entry.failed || entry.amount === null || !localRate) return null;
  return localMoney(Number(entry.amount), localRate, currency);
}

function subtitle(entry: HistoryEntry, note?: PaymentNote): string {
  if (entry.failed) return 'Failed · only the network fee was charged';
  const what = entry.direction === 'in' ? 'Received' : 'Paid';
  // Note tagihan (mis. "Coffee Latte") ikut di belakang; baris gagal tetap cuma menjelaskan kegagalannya.
  return [what, entry.time === null ? null : clockTime(entry.time), note?.message].filter(Boolean).join(' · ');
}

/** Transaksi yang sama tidak pernah tampil dua kali, walau muncul di dua halaman. */
function unique(entries: HistoryEntry[]): HistoryEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.signature) && !!seen.add(e.signature));
}

/** Kelompokkan per hari (urutan tetap: terbaru dulu). */
function byDay(entries: HistoryEntry[], now: number) {
  const groups: { key: string; label: string; entries: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const label = entry.time === null ? 'Unknown date' : dayLabel(entry.time, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.entries.push(entry);
    else groups.push({ key: `${label}-${groups.length}`, label, entries: [entry] });
  }
  return groups;
}

/** Ikon arah: masuk (hijau), keluar, atau gagal. */
function DirectionBadge({ entry }: { entry: HistoryEntry }) {
  const color = entry.failed ? colors.warn : entry.direction === 'in' ? colors.positive : colors.text;
  return (
    <View style={s.badge} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {entry.failed ? (
        <Text style={[s.badgeGlyph, { color }]}>!</Text>
      ) : (
        <Arrow down={entry.direction === 'in'} color={color} />
      )}
    </View>
  );
}

function EntryRow(props: { entry: HistoryEntry; note?: PaymentNote; localRate: number | null; currency: string }) {
  const { entry, note, localRate, currency } = props;
  const title = entryTitle(entry, note);
  const sub = subtitle(entry, note);
  const amount = amountText(entry);
  const local = localText(entry, localRate, currency);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/history/[signature]', params: { signature: entry.signature } })}
      accessibilityRole="button"
      accessibilityLabel={[title, sub, amount].filter(Boolean).join(', ')}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.pressed }]}
    >
      <DirectionBadge entry={entry} />
      <View style={s.rowMid}>
        <Text style={s.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[s.rowSub, entry.failed && { color: colors.warn }]} numberOfLines={2}>
          {sub}
        </Text>
      </View>
      <View style={s.rowEnd}>
        {amount ? (
          <Text
            style={[
              s.rowAmount,
              entry.failed ? s.failedAmount : entry.direction === 'in' && { color: colors.positive },
            ]}
            numberOfLines={1}
          >
            {amount}
          </Text>
        ) : null}
        {local ? <Text style={s.rowSub}>{local}</Text> : null}
      </View>
    </Pressable>
  );
}

/**
 * Tab History: pembayaran USDC wallet ini (masuk dan keluar) dari blockchain, per hari, terbaru dulu. Nama
 * toko dari catatan HP (pembayaran lewat Tapdrop), nilai lokal hitungan Tapdrop dengan kurs CoinGecko.
 */
export function HistoryScreen() {
  const { session: liveSession } = useSession();
  // Setelah logout tab app masih terlihat sebentar sambil memudar: riwayatnya tetap milik sesi saat tab dibuka.
  const [openedWith] = useState(liveSession);
  const owner = (liveSession ?? openedWith)?.publicKey ?? null;
  // Tab ini dipasang di belakang layar sejak app dibuka; riwayatnya baru dimuat saat tab pertama kali dibuka,
  // supaya membuka app tidak langsung mengirim puluhan permintaan ke RPC.
  const focused = useIsFocused();
  const [opened, setOpened] = useState(focused);
  if (focused && !opened) setOpened(true);

  const history = useHistory(opened ? owner : null);
  const notes = useHistoryNotes();
  const { currency, localRate, refreshRate } = useLocalRate();
  const { data, dataUpdatedAt, refetch } = history;

  // Tab dibuka lagi: muatan yang sedang jalan (mis. refresh setelah bayar, atau Load more) ditunggu saja,
  // tidak dibatalkan lalu diulang dari awal. Seperti refetch fokus bawaan React Query.
  useFocusEffect(
    useCallback(() => {
      if (data && Date.now() - dataUpdatedAt > STALE_MS) void refetch({ cancelRefetch: false });
    }, [data, dataUpdatedAt, refetch]),
  );

  // Tarik ke bawah: muat ulang riwayat dan kurs.
  const refresh = useCallback(async () => {
    await Promise.all([refetch(), refreshRate()]);
  }, [refetch, refreshRate]);
  usePullToRefresh(refresh);

  const errorText = history.error ? friendlyError(history.error) : null;
  let body: React.ReactNode;
  if (!data) {
    body = errorText ? (
      <>
        <ErrorBanner message={`Couldn’t load your payments. ${errorText}`} />
        <Button title="Try again" variant="secondary" onPress={() => refetch()} />
      </>
    ) : (
      <Card glow={false} style={s.loading}>
        <ActivityIndicator color={colors.text} />
        <Text style={styles.subtitle}>Reading your payments on {CLUSTER}…</Text>
      </Card>
    );
  } else {
    const entries = unique(data.pages.flatMap((page) => page.entries));
    // Ada nilai lokal di layar: penjelasan dan kredit CoinGecko-nya ikut tampil.
    const showsLocal = entries.some((e) => localText(e, localRate, currency) !== null);
    body = (
      <>
        {/* Tarik-ke-bawah yang gagal: daftar lama tetap tampil, tapi jangan diam saja. Selama muatan berikutnya
            jalan, error lama diberi label aksi yang baru oleh React Query, jadi banner menunggu muatan itu selesai. */}
        <ErrorBanner message={history.isRefetchError && !history.isFetching ? `Couldn’t refresh. ${errorText}` : null} />
        {entries.length === 0 ? (
          <Card glow={false} style={{ gap: 6 }}>
            <Text style={styles.value}>No payments yet</Text>
            <Text style={styles.subtitle}>Payments you make or receive with this wallet show up here.</Text>
          </Card>
        ) : (
          // "Today"/"Yesterday" dihitung dari waktu daftar ini dibaca (render harus murni, jadi bukan
          // Date.now); daftarnya dibaca ulang tiap tab dibuka lagi setelah 15 detik.
          // Cuma hari terbaru yang ber-glow: tiap glow itu kanvas Skia yang digambar ulang 15x per detik, dan
          // jumlah hari bertambah tiap Load more.
          byDay(entries, dataUpdatedAt).map((group, i) => (
            <View key={group.key} style={s.group}>
              <SectionLabel>{group.label}</SectionLabel>
              <Card glow={i === 0} style={s.list}>
                {group.entries.map((entry) => (
                  <EntryRow
                    key={entry.signature}
                    entry={entry}
                    note={notes[entry.signature]}
                    localRate={localRate}
                    currency={currency}
                  />
                ))}
              </Card>
            </View>
          ))
        )}
        <ErrorBanner
          message={history.isFetchNextPageError && !history.isFetching ? `Couldn’t load more. ${errorText}` : null}
        />
        {history.hasNextPage ? (
          <Button
            title="Load more"
            variant="secondary"
            loading={history.isFetchingNextPage}
            onPress={() => history.fetchNextPage()}
          />
        ) : null}
        {showsLocal ? (
          <View style={s.credit}>
            <Text style={s.creditNote}>≈ values are Tapdrop’s estimate at today’s USDC rate.</Text>
            <CoinGeckoCredit />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <View style={styles.screen}>
      <Text style={[styles.heroLeft, { marginTop: 6 }]}>History</Text>
      {body}
    </View>
  );
}

const s = StyleSheet.create({
  loading: { alignItems: 'center', gap: 12, paddingVertical: 28 },
  group: { gap: 10 },
  list: { padding: 6, gap: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 16,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.badge,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeGlyph: { fontSize: 18, fontWeight: '700' },
  rowMid: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 13 },
  rowEnd: { alignItems: 'flex-end', gap: 2, maxWidth: '45%' },
  rowAmount: { color: colors.text, fontSize: 15, fontWeight: '600' },
  failedAmount: { color: colors.muted, textDecorationLine: 'line-through' },
  credit: { alignItems: 'center', gap: 4, marginTop: 4 },
  creditNote: { color: colors.faint, fontSize: 12, textAlign: 'center' },
});
