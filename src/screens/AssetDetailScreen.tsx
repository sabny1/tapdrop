import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { CLUSTER } from '../config';
import { RANGE_MS, useLocalRate, type ChartRange, type PricePoint } from '../coingecko';
import { PriceChart } from '../components/PriceChart';
import { PushedScreen } from '../components/PushedScreen';
import { TokenLogo } from '../components/TokenLogo';
import { chartTime, compactUsd, localMoney, pct, price, tokenAmount, usd } from '../money';
import {
  MAX_PRICED,
  MIN_LIQUIDITY_USD,
  SOL_ID,
  findAsset,
  useAssetChart,
  usePortfolio,
  type Asset,
} from '../portfolio';
import { MASKED, useHideBalance } from '../profile';
import { useSession } from '../session';
import {
  Button,
  Card,
  CoinGeckoCredit,
  Divider,
  ErrorBanner,
  Notice,
  Pill,
  Row,
  Segmented,
  colors,
  styles,
  trendColor,
} from '../ui';

const RANGES: { value: ChartRange; label: string }[] = [
  { value: '24h', label: '24H' },
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
];

const UTM = 'utm_source=tapdrop&utm_medium=referral';

/** Asal data CoinGecko di halaman ini (Asset.source), untuk catatan di atas kreditnya. */
function sourceNote(asset: Asset): string {
  if (asset.source === 'market') return 'Price and chart aggregated across the exchanges CoinGecko tracks.';
  const hasPrice = asset.priceUsd !== null;
  const what = hasPrice && asset.chart ? 'Price and chart' : hasPrice ? 'Price' : asset.chart ? 'Chart' : null;
  return what ? `${what} from Solana DEX pools, via CoinGecko on-chain data.` : 'Token details from CoinGecko.';
}

/** Kenapa harga DEX koin ini tidak dijumlahkan di total. */
function dexNotice(asset: Asset): string {
  const lowLiquidity = `Low liquidity: under ${compactUsd(MIN_LIQUIDITY_USD)} in DEX pools, so this price can be way off.`;
  if (asset.idUnknown) {
    const reason =
      'CoinGecko’s token data didn’t load, so Tapdrop can’t tell yet whether this coin has a market price, and leaves it out of your total for now.';
    return asset.lowLiquidity ? `${reason} ${lowLiquidity}` : reason;
  }
  return asset.lowLiquidity
    ? `${lowLiquidity} Tapdrop leaves it out of your total.`
    : 'DEX price only: CoinGecko has no market price for this token, so Tapdrop leaves it out of your total.';
}

/** Halaman koin di CoinGecko (id dari data on-chain), atau pool-nya di GeckoTerminal kalau tidak ada id. */
function marketLink(asset: Asset): { label: string; url: string } | null {
  if (asset.coingeckoId && /^[a-z0-9-]+$/.test(asset.coingeckoId)) {
    return { label: 'CoinGecko ↗', url: `https://www.coingecko.com/en/coins/${asset.coingeckoId}?${UTM}` };
  }
  if (asset.topPool) {
    return { label: 'GeckoTerminal ↗', url: `https://www.geckoterminal.com/solana/pools/${asset.topPool}?${UTM}` };
  }
  return null;
}

function open(url: string) {
  Linking.openURL(url).catch(() => {});
}

/**
 * Grafik harga satu koin dengan pilihan rentang, plus perubahan, tertinggi, dan terendah di rentang itu
 * (hitungan Tapdrop dari titik grafik). `pricesFailed`: data token CoinGecko koin ini gagal dimuat, jadi
 * grafik yang tidak ada belum tentu memang tidak ada.
 */
function ChartCard({
  asset,
  pricesFailed,
  onScrub,
}: {
  asset: Asset;
  pricesFailed: boolean;
  onScrub: (p: PricePoint | null, range: ChartRange) => void;
}) {
  const [range, setRange] = useState<ChartRange>('24h');
  const chart = useAssetChart(asset, range);
  const points = chart.data;
  const stats = useMemo(() => {
    if (!points || points.length < 2) return null;
    // Titik pertama: harga di awal rentang (grafik koin) atau harga pembukaan candle tertua (pool DEX),
    // jadi perubahan dihitung dari harga yang sama dengan awal garisnya.
    const first = points[0].price;
    const last = points[points.length - 1].price;
    let high = -Infinity;
    let low = Infinity;
    for (const p of points) {
      // Candle pool DEX membawa harga tertinggi/terendahnya sendiri; grafik koin cuma sampel harga.
      high = Math.max(high, p.high ?? p.price);
      low = Math.min(low, p.low ?? p.price);
    }
    return { change: ((last - first) / first) * 100, high, low };
  }, [points]);
  const scrub = useCallback((p: PricePoint | null) => onScrub(p, range), [onScrub, range]);
  const label = RANGES.find((r) => r.value === range)?.label ?? '';

  let content: React.ReactNode;
  if (!asset.chart) {
    content = (
      <Text style={s.chartEmpty}>
        {pricesFailed ? 'Chart didn’t load. Pull down to try again.' : 'No price history for this coin yet.'}
      </Text>
    );
  } else if (chart.isPending) {
    content = <ActivityIndicator color={colors.text} />;
  } else if (!points || points.length < 2) {
    content = (
      <Text style={s.chartEmpty}>
        {chart.error ? 'Chart didn’t load. Pull down to try again.' : 'Not enough trades to draw this range.'}
      </Text>
    );
  } else {
    const from = chart.dataUpdatedAt - RANGE_MS[range];
    const first = points[0];
    const last = points[points.length - 1];
    // Bagian kosong lebih dari 5% rentang (selalu lebih lebar dari satu candle) ikut dibacakan: pembaca layar
    // juga perlu tahu pool-nya baru dibuat atau sudah lama tanpa transaksi, sama seperti yang terlihat di grafik.
    // Titik terakhir pool DEX ada di akhir candle-nya, jadi yang dibacakan sejak kapan tidak ada transaksi.
    const gap = RANGE_MS[range] / 20;
    const span = first.time - from > gap ? `since ${chartTime(first.time, range)}` : `last ${label}`;
    const idle = chart.dataUpdatedAt - last.time > gap ? `, no trades since ${chartTime(last.time, range)}` : '';
    content = (
      <PriceChart
        points={points}
        color={stats && stats.change < 0 ? colors.danger : colors.positive}
        // Sumbu x selalu selebar rentangnya (sampai saat grafik dimuat): pool yang baru dibuat atau sudah
        // lama tanpa transaksi terlihat dari bagian yang kosong, bukan direntangkan seolah penuh.
        from={from}
        to={chart.dataUpdatedAt}
        onScrub={scrub}
        accessibilityLabel={`${asset.symbol} price, ${span}: from ${price(first.price)} to ${price(last.price)}${idle}`}
      />
    );
  }

  return (
    <Card style={s.chartCard}>
      <View style={s.chartTop}>
        <Text style={styles.label}>Price · {label}</Text>
        <Segmented options={RANGES} value={range} onChange={setRange} />
      </View>
      <View style={s.chartBox}>{content}</View>
      {stats ? (
        <View style={s.stats}>
          <View style={s.stat}>
            <Text style={s.statLabel}>Change</Text>
            <Text style={[s.statValue, { color: trendColor(stats.change) }]}>{pct(stats.change)}</Text>
          </View>
          <View style={s.stat}>
            <Text style={s.statLabel}>High</Text>
            <Text style={s.statValue}>{price(stats.high)}</Text>
          </View>
          <View style={s.stat}>
            <Text style={s.statLabel}>Low</Text>
            <Text style={s.statValue}>{price(stats.low)}</Text>
          </View>
        </View>
      ) : null}
      {stats ? <Text style={s.statsNote}>Change, high and low are calculated by Tapdrop from this chart.</Text> : null}
    </Card>
  );
}

/** Halaman satu koin: harga, grafik, jumlah yang dipegang, dan data pasarnya (CoinGecko). */
export function AssetDetailScreen({ id }: { id: string }) {
  const { session } = useSession();
  const owner = session?.publicKey.toBase58() ?? null;
  const portfolio = usePortfolio(owner);
  const asset = findAsset(portfolio.data, id);
  const { currency, localRate, refreshRate } = useLocalRate();
  const { hidden } = useHideBalance();
  const [scrubbed, setScrubbed] = useState<{ point: PricePoint; range: ChartRange } | null>(null);
  const onScrub = useCallback(
    (point: PricePoint | null, range: ChartRange) => setScrubbed(point ? { point, range } : null),
    [],
  );
  const { refetch } = portfolio;
  const queryClient = useQueryClient();
  // Tarik ke bawah: saldo, harga, kurs, dan grafik dimuat ulang. Grafik yang sedang tampil langsung
  // diminta lagi; grafik lain cuma ditandai basi dan dimuat saat dibuka lagi.
  const refresh = useCallback(async () => {
    await Promise.all([
      refetch(),
      refreshRate(),
      queryClient.invalidateQueries({ queryKey: ['coingecko', 'chart'] }),
    ]);
  }, [refetch, refreshRate, queryClient]);

  if (!asset) {
    return (
      <PushedScreen title="Coin" onRefresh={refresh}>
        {portfolio.data ? (
          <Card glow={false} style={{ gap: 12 }}>
            <Text style={styles.value}>This coin isn’t in your wallet anymore.</Text>
            <Button
              title="Back to assets"
              variant="secondary"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/assets'))}
            />
          </Card>
        ) : portfolio.error ? (
          <ErrorBanner message={portfolio.error.message} />
        ) : (
          <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />
        )}
      </PushedScreen>
    );
  }

  const shownPrice = scrubbed?.point.price ?? asset.priceUsd;
  // Token yang tidak dicek memang tidak pernah dicarikan harganya, jadi error harga tidak berlaku.
  const walletPriceError = asset.checked ? (portfolio.data?.priceError ?? null) : null;
  // Koin yang harganya sudah ada tidak diberi banner "Prices didn't load", kecuali id koinnya yang gagal
  // dimuat: harga DEX-nya ada, tapi harga pasarnya belum bisa dicari.
  const priceError = asset.priceUsd === null || asset.idUnknown ? walletPriceError : null;
  const market = marketLink(asset);
  const explorer = `https://explorer.solana.com/address/${asset.id === SOL_ID ? owner : asset.mint}`;
  const hasMarketData =
    asset.marketCapUsd !== null || asset.volume24hUsd !== null || asset.liquidityUsd !== null;

  return (
    <PushedScreen
      title={
        <>
          <TokenLogo uri={asset.logo} symbol={asset.symbol} size={30} />
          <Text style={s.title} numberOfLines={1} accessibilityRole="header">
            {asset.name}
          </Text>
        </>
      }
      right={<Pill label="mainnet" tone="purple" />}
      onRefresh={refresh}
    >
      {/* Tarik-ke-bawah yang gagal: angka lama tetap tampil, tapi jangan diam saja. */}
      <ErrorBanner message={portfolio.error ? `Couldn’t refresh. ${portfolio.error.message}` : null} />
      <View style={s.hero}>
        <Text style={s.price} numberOfLines={1} adjustsFontSizeToFit>
          {shownPrice !== null
            ? price(shownPrice)
            : !asset.checked
              ? 'Price not checked'
              : priceError
                ? 'Price unavailable'
                : 'No market price'}
        </Text>
        {scrubbed ? (
          <Text style={s.heroSub}>{chartTime(scrubbed.point.time, scrubbed.range)}</Text>
        ) : asset.change24h !== null ? (
          <Text style={[s.heroSub, { color: trendColor(asset.change24h) }]}>
            {pct(asset.change24h)}
            <Text style={{ color: colors.muted }}> · 24h</Text>
          </Text>
        ) : (
          <Text style={s.heroSub}>{asset.symbol}</Text>
        )}
      </View>

      <ErrorBanner message={priceError ? `Prices didn’t load. ${priceError}` : null} />

      {asset.checked ? (
        <ChartCard
          asset={asset}
          // Pool teratasnya tidak diketahui kalau data token gagal dimuat, walau harga DEX-nya ada.
          pricesFailed={asset.idUnknown}
          onScrub={onScrub}
        />
      ) : (
        <Notice
          message={`Not checked: Tapdrop looks up prices for up to ${MAX_PRICED} tokens per wallet, SOL and well-known coins first, and this one wasn’t among them. It isn’t counted in your total.`}
        />
      )}

      <Card glow={false} style={{ gap: 10 }}>
        <Text style={styles.label}>{CLUSTER === 'mainnet' ? 'Your balance' : 'Your balance on mainnet'}</Text>
        <Row label="Amount" value={`${hidden ? MASKED : tokenAmount(asset.amount)} ${asset.symbol}`} strong />
        <Row label="Value" value={asset.valueUsd === null ? '—' : hidden ? MASKED : usd(asset.valueUsd)} strong />
        {asset.valueUsd !== null && localRate ? (
          <Row
            label={currency.toUpperCase()}
            value={hidden ? MASKED : localMoney(asset.valueUsd, localRate, currency)}
          />
        ) : null}
      </Card>

      {asset.source === 'dex' && asset.priceUsd !== null ? <Notice message={dexNotice(asset)} /> : null}

      {hasMarketData ? (
        <Card glow={false} style={{ gap: 10 }}>
          <Text style={styles.label}>Market</Text>
          {asset.marketCapUsd !== null ? <Row label="Market cap" value={compactUsd(asset.marketCapUsd)} /> : null}
          {asset.volume24hUsd !== null ? <Row label="24h volume" value={compactUsd(asset.volume24hUsd)} /> : null}
          {asset.liquidityUsd !== null ? <Row label="DEX liquidity" value={compactUsd(asset.liquidityUsd)} /> : null}
        </Card>
      ) : null}

      {/* Nama, logo, harga, grafik, dan data pasar di atas berasal dari CoinGecko (sumbernya disebutkan);
          nilai saldo hitungan Tapdrop sendiri. */}
      {asset.fromCoinGecko ? (
        <View style={s.credit}>
          <Text style={s.creditNote}>
            {sourceNote(asset)}
            {asset.valueUsd !== null ? ' Your balance’s value is calculated by Tapdrop.' : ''}
          </Text>
          <CoinGeckoCredit />
        </View>
      ) : null}

      <Card glow={false} style={{ gap: 10 }}>
        <Text style={styles.label}>{asset.id === SOL_ID ? 'Native coin' : 'Token mint'}</Text>
        {asset.id === SOL_ID ? (
          <Text style={styles.subtitle}>SOL pays network fees on Solana.</Text>
        ) : (
          <Text selectable style={[styles.mono, s.mint]}>
            {asset.mint}
          </Text>
        )}
        <Divider />
        <View style={s.links}>
          {market ? (
            <Button title={market.label} variant="secondary" onPress={() => open(market.url)} style={{ flex: 1 }} />
          ) : null}
          <Button title="Explorer ↗" variant="secondary" onPress={() => open(explorer)} style={{ flex: 1 }} />
        </View>
      </Card>
    </PushedScreen>
  );
}

const s = StyleSheet.create({
  title: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, flexShrink: 1 },
  hero: { gap: 4, marginTop: 6, paddingHorizontal: 4 },
  price: { color: colors.text, fontSize: 40, fontWeight: '700', letterSpacing: -1.2 },
  heroSub: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  chartCard: { gap: 10, paddingHorizontal: 12 },
  chartTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6 },
  chartBox: { height: 180, justifyContent: 'center' },
  chartEmpty: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  stats: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  stat: { gap: 2 },
  statLabel: { color: colors.faint, fontSize: 12 },
  statValue: { color: colors.text, fontSize: 14, fontWeight: '600' },
  statsNote: { color: colors.faint, fontSize: 12, paddingHorizontal: 6 },
  mint: { color: colors.text, fontSize: 13, lineHeight: 19 },
  links: { flexDirection: 'row', gap: 10 },
  credit: { alignItems: 'center', gap: 4 },
  creditNote: { color: colors.faint, fontSize: 12, textAlign: 'center', paddingHorizontal: 12 },
});
