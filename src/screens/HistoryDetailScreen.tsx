import React, { useCallback } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { useLocalRate } from '../coingecko';
import { PushedScreen } from '../components/PushedScreen';
import { USDC_DECIMALS } from '../config';
import { friendlyError } from '../errors';
import { explorerTxUrl, useHistoryEntry, type HistoryEntry } from '../history';
import { useHistoryNotes, type PaymentNote } from '../historyNotes';
import { fullDate, solAmount, usdcAmount } from '../money';
import { useSession } from '../session';
import { fromBaseUnits, toBaseUnits } from '../solanaPay';
import {
  BigAmount,
  Button,
  Card,
  CoinGeckoCredit,
  Divider,
  ErrorBanner,
  Notice,
  Pill,
  Row,
  colors,
  shortAddress,
  styles,
} from '../ui';
import { localText } from './HistoryScreen';

const MINUS = '−';

/**
 * Harga yang ditagih untuk pembayaran masuk yang dipotong fee Tapdrop. Fee ditanggung merchant, jadi cuma struk
 * merchant yang menulisnya; struk pembeli cukup menulis harga yang dibayar. Null kalau tidak ada fee.
 */
function chargedBeforeFee(entry: HistoryEntry): string | null {
  if (entry.direction !== 'in' || !entry.tapdropFee || entry.amount === null) return null;
  const amount = toBaseUnits(entry.amount, USDC_DECIMALS);
  const fee = toBaseUnits(entry.tapdropFee, USDC_DECIMALS);
  return fromBaseUnits(amount + fee, USDC_DECIMALS);
}

/** Isi struk satu transaksi yang ditemukan. */
function Receipt(props: { entry: HistoryEntry; note?: PaymentNote; localRate: number | null; currency: string }) {
  const { entry, note, localRate, currency } = props;
  const sign = entry.failed ? '' : entry.direction === 'in' ? '+' : MINUS;
  const local = localText(entry, localRate, currency);
  const wallet = entry.counterparty ? shortAddress(entry.counterparty) : 'Unknown';
  const charged = chargedBeforeFee(entry);
  return (
    <>
      <Card style={s.top}>
        <Pill label={entry.failed ? 'Failed' : 'Confirmed'} tone={entry.failed ? 'warn' : 'positive'} />
        <BigAmount value={entry.amount === null ? '—' : `${sign}${usdcAmount(entry.amount)}`} unit="USDC" size={44} />
        {local ? (
          <View style={s.estimate}>
            <Text style={styles.label}>{local}</Text>
            <Text style={s.estimateNote}>≈ values are Tapdrop’s estimate at today’s USDC rate.</Text>
            <CoinGeckoCredit />
          </View>
        ) : null}
      </Card>
      {entry.failed ? (
        <Notice message="This payment failed on the network, so no USDC moved. Only the network fee was charged." />
      ) : null}
      <Card style={s.details}>
        {entry.direction === 'out' ? (
          <>
            {/* Pembayaran keluar: nama toko (kalau dicatat) lalu wallet-nya. */}
            <Row label="To" value={note?.label ?? wallet} />
            {note?.label && entry.counterparty ? <Row label="Wallet" value={wallet} /> : null}
          </>
        ) : (
          <>
            {/* Pembayaran masuk: label tagihan milik sendiri, bukan nama pengirim. */}
            <Row label="From" value={wallet} />
            {note?.label ? <Row label="For" value={note.label} /> : null}
          </>
        )}
        {note?.message ? <Row label="Note" value={note.message} /> : null}
        {note?.paidWith ? <Row label="Paid with" value={note.paidWith} /> : null}
        {charged && entry.tapdropFee ? (
          <>
            {/* Fee 1% ditanggung merchant: pembeli membayar harga penuh, merchant menerima 99%. */}
            <Row label="Charged" value={`${usdcAmount(charged)} USDC`} />
            <Row label="Tapdrop fee" value={`${usdcAmount(entry.tapdropFee)} USDC`} />
          </>
        ) : null}
        <Row label="Date" value={entry.time === null ? 'Unknown' : fullDate(entry.time)} />
        {entry.fee !== null ? <Row label="Network fee" value={solAmount(entry.fee)} /> : null}
        <Divider />
        <Row label="Transaction" value={shortAddress(entry.signature)} />
      </Card>
    </>
  );
}

/** Halaman struk satu transaksi dari tab History (dibuka di atas tab app). */
export function HistoryDetailScreen({ signature }: { signature: string }) {
  const { session } = useSession();
  const owner = session?.publicKey ?? null;
  const tx = useHistoryEntry(owner, signature);
  const notes = useHistoryNotes();
  const { currency, localRate, refreshRate } = useLocalRate();
  const { refetch } = tx;

  // Tarik ke bawah: muat ulang transaksinya (mis. belum ketemu karena baru terkonfirmasi) dan kurs.
  const refresh = useCallback(async () => {
    await Promise.all([refetch(), refreshRate()]);
  }, [refetch, refreshRate]);

  let body: React.ReactNode;
  if (tx.data) {
    body = <Receipt entry={tx.data} note={notes[signature]} localRate={localRate} currency={currency} />;
  } else if (tx.data === null) {
    body = (
      <Card glow={false} style={{ gap: 6 }}>
        <Text style={styles.value}>Transaction not found</Text>
        <Text style={styles.subtitle}>It may not be confirmed yet. Pull down to try again.</Text>
      </Card>
    );
  } else if (tx.error) {
    body = <ErrorBanner message={`Couldn’t load this payment. ${friendlyError(tx.error)}`} />;
  } else {
    body = (
      <Card glow={false} style={s.loading}>
        <ActivityIndicator color={colors.text} />
        <Text style={styles.subtitle}>Loading payment…</Text>
      </Card>
    );
  }

  return (
    <PushedScreen title="Payment" backTo="/history" onRefresh={refresh}>
      {body}
      <Button
        title="View on Solana Explorer ↗"
        variant="secondary"
        onPress={() => Linking.openURL(explorerTxUrl(signature)).catch(() => {})}
      />
    </PushedScreen>
  );
}

const s = StyleSheet.create({
  top: { gap: 14, alignItems: 'center', paddingVertical: 22 },
  estimate: { alignItems: 'center', gap: 4 },
  estimateNote: { color: colors.faint, fontSize: 12, textAlign: 'center' },
  details: { gap: 12 },
  loading: { alignItems: 'center', gap: 12, paddingVertical: 28 },
});
