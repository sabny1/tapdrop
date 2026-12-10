import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CLUSTER } from '../config';
import { useLocalRate } from '../coingecko';
import { PushedScreen } from '../components/PushedScreen';
import { TokenLogo } from '../components/TokenLogo';
import { compactUsd, localMoney, pct, signedLocal, signedUsd, tokenAmount, usd } from '../money';
import { MAX_PRICED, MIN_LIQUIDITY_USD, usePortfolio, type Asset } from '../portfolio';
import { MASKED, useHideBalance } from '../profile';
import { useSession } from '../session';
import { Button, Card, CoinGeckoCredit, ErrorBanner, Pill, SectionLabel, colors, styles, trendColor } from '../ui';

function openAsset(asset: Asset) {
  router.push({ pathname: '/assets/[id]', params: { id: asset.id } });
}

/** Satu koin di daftar: logo, nama, jumlah, nilai, dan perubahan 24 jam. */
function AssetRow({ asset, hidden }: { asset: Asset; hidden: boolean }) {
  const value =
    asset.valueUsd !== null ? (hidden ? MASKED : usd(asset.valueUsd)) : asset.checked ? 'No price' : 'Not checked';
  const amount = `${hidden ? MASKED : tokenAmount(asset.amount)} ${asset.symbol}`;
  // Nilai yang tidak ikut dijumlahkan di total (harga DEX saja, atau tanpa harga) ditampilkan redup.
  const counted = asset.source === 'market' && asset.valueUsd !== null;
  return (
    <Pressable
      onPress={() => openAsset(asset)}
      accessibilityRole="button"
      accessibilityLabel={hidden ? `${asset.name}, balance hidden` : `${asset.name}, ${amount}, ${value}`}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.pressed }]}
    >
      <TokenLogo uri={asset.logo} symbol={asset.symbol} size={40} />
      <View style={s.rowMid}>
        <Text style={s.rowName} numberOfLines={1}>
          {asset.name}
        </Text>
        <Text style={s.rowSub} numberOfLines={1}>
          {amount}
        </Text>
      </View>
      <View style={s.rowEnd}>
        <Text style={[s.rowValue, !counted && { color: colors.muted }]}>{value}</Text>
        {asset.lowLiquidity ? (
          <Text style={[s.rowSub, { color: colors.warn }]}>Low liquidity</Text>
        ) : asset.change24h !== null ? (
          <Text style={[s.rowChange, { color: trendColor(asset.change24h) }]}>{pct(asset.change24h)}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Halaman Assets: semua koin di wallet (Solana mainnet) dengan harga dan perubahan 24 jam dari CoinGecko. */
export function AssetsScreen() {
  const { session } = useSession();
  const owner = session?.publicKey.toBase58() ?? null;
  const { data, error, refetch } = usePortfolio(owner);
  const { currency, localRate, refreshRate } = useLocalRate();
  const { hidden, toggle } = useHideBalance();
  // null: belum pernah dibuka/ditutup pengguna (lihat othersOpen).
  const [showOthers, setShowOthers] = useState<boolean | null>(null);
  const [showUnchecked, setShowUnchecked] = useState(false);

  const refresh = useCallback(async () => {
    await Promise.all([refetch(), refreshRate()]);
  }, [refetch, refreshRate]);

  let body: React.ReactNode;
  if (!data) {
    body = error ? (
      <>
        <ErrorBanner message={error.message} />
        <Button title="Try again" variant="secondary" onPress={() => refetch()} />
      </>
    ) : (
      <Card glow={false} style={s.loading}>
        <ActivityIndicator color={colors.text} />
        <Text style={styles.subtitle}>Reading your wallet on Solana mainnet…</Text>
      </Card>
    );
  } else {
    const { listed, others, unchecked, totalUsd, change24hUsd } = data;
    const before = change24hUsd === null ? null : totalUsd - change24hUsd;
    const changePct = change24hUsd !== null && before ? (change24hUsd / before) * 100 : null;
    const counted = listed.length > 0;
    const empty = listed.length === 0 && others.length === 0 && unchecked.length === 0;
    // Harga pasar atau id koin gagal dimuat, atau ada token yang tidak dicek: totalnya bisa kurang dari isi
    // wallet. Harga DEX yang gagal tidak termasuk, karena memang tidak pernah dijumlahkan.
    const incomplete = data.countError || unchecked.length > 0;
    // Ada data CoinGecko di halaman ini (nama, logo, harga, atau grafik): kreditnya ditampilkan.
    const fromCoinGecko = [...listed, ...others].some((a) => a.fromCoinGecko);
    // "Other tokens" terbuka sendiri kalau tidak ada koin yang dijumlahkan, sampai pengguna menutupnya.
    const othersOpen = showOthers ?? !counted;

    body = (
      <>
        {/* Tarik-ke-bawah yang gagal: angka lama tetap tampil, tapi jangan diam saja. */}
        <ErrorBanner message={error ? `Couldn’t refresh. ${error.message}` : null} />
        <Card style={s.total}>
          {/* Total yang tidak lengkap (atau tidak ada) jangan tampil seolah lengkap, atau seolah $0. */}
          <View style={s.totalHead}>
            <Text style={styles.label}>{incomplete && counted ? 'Total value (incomplete)' : 'Total value'}</Text>
            <Pressable
              onPress={toggle}
              hitSlop={14}
              accessibilityRole="button"
              accessibilityLabel={hidden ? 'Show balances' : 'Hide balances'}
            >
              <Text style={s.toggle}>{hidden ? 'Show' : 'Hide'}</Text>
            </Pressable>
          </View>
          <Text style={s.totalValue} numberOfLines={1} adjustsFontSizeToFit>
            {incomplete && !counted ? '—' : hidden ? MASKED : usd(totalUsd)}
          </Text>
          {/* Saldo tersembunyi: persentasenya tetap tampil, nominalnya tidak. */}
          {change24hUsd !== null && !(hidden && changePct === null) ? (
            <Text style={[s.totalChange, { color: trendColor(changePct) }]}>
              {hidden ? pct(changePct!) : signedUsd(change24hUsd)}
              {!hidden && changePct !== null ? ` (${pct(changePct)})` : ''}
              <Text style={s.totalChangeLabel}> · 24h</Text>
            </Text>
          ) : null}
          {!hidden && localRate && totalUsd > 0 ? (
            <Text style={styles.label}>
              {localMoney(totalUsd, localRate, currency)}
              {change24hUsd !== null ? (
                <Text style={{ color: trendColor(changePct) }}>
                  {' '}
                  ({signedLocal(change24hUsd, localRate, currency)})
                </Text>
              ) : null}
            </Text>
          ) : null}
        </Card>

        <ErrorBanner message={data.priceError ? `Prices didn’t load. ${data.priceError}` : null} />
        {CLUSTER !== 'mainnet' ? (
          <Text style={s.note}>
            Read from Solana mainnet, where coins have market prices. Tapdrop payments still use {CLUSTER}.
          </Text>
        ) : null}

        <SectionLabel right={<Text style={s.count}>{listed.length}</Text>}>Coins</SectionLabel>
        {empty ? (
          <Card glow={false} style={{ gap: 6 }}>
            <Text style={styles.value}>Nothing here yet</Text>
            <Text style={styles.subtitle}>
              This wallet holds no coins on Solana mainnet. Tokens you receive there show up here with live
              prices.
            </Text>
          </Card>
        ) : listed.length > 0 ? (
          <Card style={s.list}>
            {listed.map((a) => (
              <AssetRow key={a.id} asset={a} hidden={hidden} />
            ))}
          </Card>
        ) : (
          <Text style={s.note}>
            {data.countError
              ? 'Prices didn’t load, so nothing is counted yet. Pull down to try again.'
              : unchecked.length > 0
                ? 'None of the tokens Tapdrop checked has a CoinGecko market price, so nothing is counted yet.'
                : 'None of your tokens has a CoinGecko market price, so none is counted in the total.'}
          </Text>
        )}

        {/* Harga, logo, dan perubahan 24 jam berasal dari CoinGecko; nilai, total, dan label likuiditas
            hitungan Tapdrop sendiri, dan aturan atribusi minta itu disebutkan. */}
        {fromCoinGecko ? (
          <View style={s.credit}>
            <Text style={s.creditNote}>
              Values, the total, its 24h change and liquidity labels are calculated by Tapdrop.
            </Text>
            <CoinGeckoCredit />
          </View>
        ) : null}

        {others.length > 0 ? (
          <>
            <SectionLabel
              right={
                <Pressable
                  onPress={() => setShowOthers(!othersOpen)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={
                    othersOpen ? 'Hide other tokens' : `Show ${others.length} other token${others.length === 1 ? '' : 's'}`
                  }
                  accessibilityState={{ expanded: othersOpen }}
                >
                  <Text style={s.toggle}>{othersOpen ? 'Hide' : `Show ${others.length}`}</Text>
                </Pressable>
              }
            >
              Other tokens
            </SectionLabel>
            <Text style={s.note}>
              {data.countError
                ? 'Tapdrop leaves these out of the total: their market price didn’t load, or they only have a DEX price, which is easy to fake.'
                : `Tapdrop leaves these out of the total: they have no CoinGecko market price, and a price from DEX pools alone is easy to fake. Low liquidity means under ${compactUsd(MIN_LIQUIDITY_USD)} in those pools.`}
            </Text>
            {othersOpen ? (
              <Card glow={false} style={s.list}>
                {others.map((a) => (
                  <AssetRow key={a.id} asset={a} hidden={hidden} />
                ))}
              </Card>
            ) : null}
          </>
        ) : null}

        {unchecked.length > 0 ? (
          <>
            <SectionLabel
              right={
                <Pressable
                  onPress={() => setShowUnchecked(!showUnchecked)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showUnchecked
                      ? 'Hide not checked tokens'
                      : `Show ${unchecked.length} not checked token${unchecked.length === 1 ? '' : 's'}`
                  }
                  accessibilityState={{ expanded: showUnchecked }}
                >
                  <Text style={s.toggle}>{showUnchecked ? 'Hide' : `Show ${unchecked.length}`}</Text>
                </Pressable>
              }
            >
              Not checked
            </SectionLabel>
            <Text style={s.note}>
              Tapdrop looks up prices for up to {MAX_PRICED} tokens per wallet, SOL and well-known coins first. These
              weren’t checked, so your total may be missing some coins.
            </Text>
            {showUnchecked ? (
              <Card glow={false} style={s.list}>
                {unchecked.map((a) => (
                  <AssetRow key={a.id} asset={a} hidden={hidden} />
                ))}
              </Card>
            ) : null}
          </>
        ) : null}

        {data.collectibles > 0 ? (
          <Text style={s.note}>
            {data.collectibles} NFT{data.collectibles === 1 ? '' : 's'} not shown.
          </Text>
        ) : null}
      </>
    );
  }

  return (
    <PushedScreen title="Assets" right={<Pill label="mainnet" tone="purple" />} onRefresh={refresh}>
      {body}
    </PushedScreen>
  );
}

const s = StyleSheet.create({
  loading: { alignItems: 'center', gap: 12, paddingVertical: 28 },
  total: { gap: 6, marginTop: 4 },
  totalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalValue: { color: colors.text, fontSize: 40, fontWeight: '700', letterSpacing: -1.2 },
  totalChange: { fontSize: 15, fontWeight: '600' },
  totalChangeLabel: { color: colors.muted, fontWeight: '500' },
  note: { color: colors.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  count: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  toggle: { color: colors.purple, fontSize: 14, fontWeight: '700' },
  list: { padding: 6, gap: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 16,
  },
  rowMid: { flex: 1, gap: 2 },
  rowName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 13 },
  rowEnd: { alignItems: 'flex-end', gap: 2, maxWidth: '45%' },
  rowValue: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowChange: { fontSize: 13, fontWeight: '600' },
  credit: { alignItems: 'center', gap: 4, marginTop: 4 },
  creditNote: { color: colors.faint, fontSize: 12, textAlign: 'center' },
});
