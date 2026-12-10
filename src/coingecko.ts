import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { API_HEADERS, COINGECKO_BASE_URL, MIN_VOLUME_24H_USD } from './config';
import { useCurrency } from './currency';
import { httpError } from './errors';

/**
 * GET ke CoinGecko, lewat proxy Tapdrop kalau diatur (config.ts). API key-nya ditambahkan proxy di
 * server, jadi app sendiri tidak pernah mengirim key.
 */
async function cg<T>(path: string): Promise<T> {
  const res = await fetch(`${COINGECKO_BASE_URL}${path}`, { headers: API_HEADERS });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const code = body?.error_code ?? body?.status?.error_code;
    throw httpError(`CoinGecko error ${res.status}${code ? ` (${code})` : ''}`, res.status);
  }
  return res.json() as Promise<T>;
}

/** Harga 1 USDC dalam mata uang lokal, untuk menampilkan "≈ S$6.05". */
export async function usdcToLocal(currency: string): Promise<number> {
  const data = await cg<Record<string, Record<string, number>>>(
    `/simple/price?ids=usd-coin&vs_currencies=${currency}`,
  );
  const rate = data['usd-coin']?.[currency];
  if (typeof rate !== 'number') throw new Error(`No ${currency.toUpperCase()} exchange rate available`);
  return rate;
}

/** Kurs dianggap masih baru selama ini (ms): pindah tab tidak meminta CoinGecko lagi. */
const RATE_FRESH_MS = 60_000;

/**
 * Kurs USDC → mata uang lokal, dipakai bersama semua tab lewat React Query: satu permintaan ke
 * CoinGecko untuk semua layar. `currency` mata uang pilihan pengguna. `localRate` null selama kurs mata uang
 * itu belum pernah berhasil dimuat, `rateAt` waktu kursnya diambil. `refreshRate` (untuk tarik-ke-bawah)
 * memuat ulang dan tidak pernah melempar error.
 */
export function useLocalRate() {
  const { currency } = useCurrency();
  const { data, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['coingecko', 'usdc-price', currency],
    queryFn: () => usdcToLocal(currency),
    staleTime: RATE_FRESH_MS,
  });
  const refreshRate = useCallback(async () => {
    await refetch();
  }, [refetch]);
  return { currency, localRate: data ?? null, rateAt: dataUpdatedAt, refreshRate };
}

/**
 * Harga 1 SOL dalam USD (null selama belum dimuat), untuk nilai lokal saldo SOL di Profile. Lewat jalur harga
 * USD yang sama dengan halaman Assets; nilai lokalnya tinggal dikali kurs `useLocalRate`.
 */
export function useSolPrice() {
  const { data, refetch } = useQuery({
    queryKey: ['coingecko', 'sol-price'],
    queryFn: async () => (await coinMarkets(['solana'])).get('solana')?.priceUsd ?? null,
    staleTime: RATE_FRESH_MS,
  });
  const refreshSolPrice = useCallback(async () => {
    await refetch();
  }, [refetch]);
  return { solPrice: data ?? null, refreshSolPrice };
}

export type LiquidityCheck = {
  ok: boolean;
  priceUsd?: number;
  volume24hUsd?: number;
  reason?: string;
};

/** Cek pertama: token harus dikenal CoinGecko dan volume 24 jamnya cukup. */
export async function checkTokenLiquidity(mint: string): Promise<LiquidityCheck> {
  const data = await cg<Record<string, { usd?: number; usd_24h_vol?: number }>>(
    `/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_24hr_vol=true`,
  );
  // Key bisa dikembalikan dalam huruf kecil, jadi cocokkan tanpa peduli kapital.
  const key = Object.keys(data).find((k) => k.toLowerCase() === mint.toLowerCase());
  const info = key ? data[key] : undefined;

  if (!info || typeof info.usd !== 'number') {
    return { ok: false, reason: 'Token isn’t listed on CoinGecko.' };
  }
  const volume = info.usd_24h_vol ?? 0;
  if (volume < MIN_VOLUME_24H_USD) {
    return {
      ok: false,
      priceUsd: info.usd,
      volume24hUsd: volume,
      reason: `24h volume is only $${Math.round(volume).toLocaleString('en-US')}, too hard to sell.`,
    };
  }
  return { ok: true, priceUsd: info.usd, volume24hUsd: volume };
}

/* ---------- Data on-chain (halaman Assets) ---------- */

/** Paling banyak sekian alamat per permintaan on-chain CoinGecko (tokens/multi, simple token_price). */
export const ONCHAIN_BATCH = 30;

/** Angka dari jawaban CoinGecko (sering berupa string desimal panjang); null kalau tidak ada / tidak sah. */
function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** Alamat Solana (base58, 32–44 karakter). Alamat dari jawaban API dicek dulu sebelum masuk ke URL. */
export function isSolanaAddress(v: unknown): v is string {
  return typeof v === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
}

/** Id koin CoinGecko ("solana", "usd-coin", ...): huruf kecil, angka, dan tanda hubung saja. */
export function isCoinId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
}

/** Bilangan positif, atau null (market cap 0 dari CoinGecko artinya tidak diketahui). */
function positive(v: unknown): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}

/** Cari nilai milik `address` di objek berkunci alamat, tanpa peduli huruf besar/kecil kuncinya. */
function byAddress<T>(record: Record<string, T> | undefined, address: string): T | undefined {
  if (!record) return undefined;
  if (address in record) return record[address];
  const lower = address.toLowerCase();
  const key = Object.keys(record).find((k) => k.toLowerCase() === lower);
  return key === undefined ? undefined : record[key];
}

export type OnchainToken = {
  name: string | null;
  symbol: string | null;
  /** Logo token (gambar CoinGecko), kalau ada. */
  imageUrl: string | null;
  coingeckoId: string | null;
  /** Pool DEX teratas token ini menurut CoinGecko (top_pools: likuiditas + volume 24 jam), untuk grafik harga. */
  topPool: string | null;
};

/**
 * Nama, simbol, logo, dan pool teratas beberapa token Solana (maks. ONCHAIN_BATCH alamat), dari
 * /onchain/networks/solana/tokens/multi. Token yang tidak dikenal CoinGecko tidak ada di hasilnya.
 */
export async function onchainTokens(addresses: string[]): Promise<Map<string, OnchainToken>> {
  type Item = {
    attributes?: Record<string, unknown>;
    relationships?: { top_pools?: { data?: { id?: string }[] } };
  };
  const data = await cg<{ data?: Item[] }>(`/onchain/networks/solana/tokens/multi/${addresses.join(',')}`);
  // Hasil dikunci dengan alamat yang diminta: yang sama persis dulu, lalu tanpa peduli huruf besar/kecil.
  const exact = new Set(addresses);
  const requested = new Map(addresses.map((address) => [address.toLowerCase(), address]));
  const result = new Map<string, OnchainToken>();
  for (const item of data.data ?? []) {
    const a = item.attributes ?? {};
    const raw = text(a.address) ?? '';
    const address = exact.has(raw) ? raw : requested.get(raw.toLowerCase());
    if (!address) continue;
    // Id pool berbentuk "solana_<alamat pool>".
    const poolId = item.relationships?.top_pools?.data?.[0]?.id ?? '';
    const pool = poolId.startsWith('solana_') ? poolId.slice('solana_'.length) : null;
    // Token tanpa logo diberi "missing.png" (bukan URL), jadi cuma URL https yang dipakai.
    const image = text(a.image_url);
    result.set(address, {
      name: text(a.name),
      symbol: text(a.symbol),
      imageUrl: image?.startsWith('https://') ? image : null,
      coingeckoId: isCoinId(a.coingecko_coin_id) ? a.coingecko_coin_id : null,
      topPool: isSolanaAddress(pool) ? pool : null,
    });
  }
  return result;
}

export type OnchainPrice = {
  priceUsd: number | null;
  /** Perubahan harga 24 jam, persen. */
  change24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  /** Total likuiditas di pool DEX. */
  liquidityUsd: number | null;
};

/**
 * Harga USD, perubahan 24 jam, market cap, volume, dan likuiditas beberapa token Solana (maks.
 * ONCHAIN_BATCH alamat), dari /onchain/simple/networks/solana/token_price. Ikut menghargai token
 * long-tail yang cuma diperdagangkan di DEX.
 */
export async function onchainPrices(addresses: string[]): Promise<Map<string, OnchainPrice>> {
  type Attrs = Partial<
    Record<
      | 'token_prices'
      | 'h24_price_change_percentage'
      | 'market_cap_usd'
      | 'h24_volume_usd'
      | 'total_reserve_in_usd',
      Record<string, unknown>
    >
  >;
  const data = await cg<{ data?: { attributes?: Attrs } }>(
    `/onchain/simple/networks/solana/token_price/${addresses.join(',')}` +
      '?include_market_cap=true&include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true',
  );
  const a = data.data?.attributes ?? {};
  const result = new Map<string, OnchainPrice>();
  for (const address of addresses) {
    const priceUsd = num(byAddress(a.token_prices, address));
    if (priceUsd === null || priceUsd <= 0) continue;
    result.set(address, {
      priceUsd,
      change24h: num(byAddress(a.h24_price_change_percentage, address)),
      marketCapUsd: positive(byAddress(a.market_cap_usd, address)),
      volume24hUsd: num(byAddress(a.h24_volume_usd, address)),
      liquidityUsd: num(byAddress(a.total_reserve_in_usd, address)),
    });
  }
  return result;
}

/** Paling banyak sekian id koin per permintaan /simple/price. */
export const COIN_BATCH = 50;

export type CoinMarket = {
  priceUsd: number;
  /** Perubahan harga 24 jam, persen. */
  change24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
};

/**
 * Harga koin yang terdaftar di CoinGecko (maks. COIN_BATCH id), gabungan semua pasar yang dilacak
 * CoinGecko, dari /simple/price. Lebih tahan manipulasi daripada harga satu pool DEX: data on-chain
 * Wrapped SOL, misalnya, bisa diambil dari pool dengan likuiditas palsu yang sudah lama tidak dipakai.
 */
export async function coinMarkets(ids: string[]): Promise<Map<string, CoinMarket>> {
  const data = await cg<Record<string, Record<string, unknown> | undefined>>(
    `/simple/price?ids=${ids.join(',')}&vs_currencies=usd` +
      '&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true',
  );
  const result = new Map<string, CoinMarket>();
  for (const id of ids) {
    const info = data[id];
    const priceUsd = positive(info?.usd);
    if (priceUsd === null) continue;
    result.set(id, {
      priceUsd,
      change24h: num(info?.usd_24h_change),
      marketCapUsd: positive(info?.usd_market_cap),
      volume24hUsd: num(info?.usd_24h_vol),
    });
  }
  return result;
}

export type ChartRange = '24h' | '7d' | '30d';
/**
 * Satu titik grafik: waktu (ms) dan harga. `high`/`low`: harga tertinggi/terendah yang diwakili titik
 * ini (candle pool DEX, atau titik-titik grafik koin yang diperjarang).
 */
export type PricePoint = { time: number; price: number; high?: number; low?: number };

/** Panjang tiap rentang grafik (ms). */
export const RANGE_MS: Record<ChartRange, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };

/**
 * Ukuran candle per rentang grafik (pool OHLCV CoinGecko): sekitar 30–100 titik. Limit-nya satu candle lebih
 * dari rentangnya: candle mulai di kelipatan ukurannya (UTC), jadi candle tertua biasanya mulai sebelum awal
 * rentang, dan candle terbaru masih berjalan.
 */
const CHART_RANGES: Record<
  ChartRange,
  { timeframe: 'minute' | 'hour' | 'day'; aggregate: number; limit: number; candleMs: number }
> = {
  '24h': { timeframe: 'minute', aggregate: 15, limit: 97, candleMs: 15 * 60_000 },
  '7d': { timeframe: 'hour', aggregate: 4, limit: 43, candleMs: 4 * 3_600_000 },
  '30d': { timeframe: 'day', aggregate: 1, limit: 31, candleMs: 86_400_000 },
};

/**
 * Riwayat harga USD `token` di pool DEX-nya, urut dari yang terlama: harga pembukaan candle tertua di awal
 * candle itu, lalu harga penutupan tiap candle di akhir candle-nya.
 * Dari /onchain/networks/solana/pools/{pool}/ohlcv; `token` memilih sisi pool yang dihargai.
 * Interval tanpa transaksi ikut diminta (include_empty_intervals, isinya harga penutupan sebelumnya),
 * jadi pool yang sepi tampil datar, bukan beberapa transaksi lama yang direntangkan selebar grafik.
 * Candle di luar rentang tetap dibuang: grafik "24H" tidak boleh menggambar transaksi dari 10 hari lalu.
 */
export async function poolChart(pool: string, token: string, range: ChartRange): Promise<PricePoint[]> {
  if (!isSolanaAddress(pool) || !isSolanaAddress(token)) throw new Error('No price history for this coin.');
  const { timeframe, aggregate, limit, candleMs } = CHART_RANGES[range];
  const data = await cg<{ data?: { attributes?: { ohlcv_list?: unknown[][] } } }>(
    `/onchain/networks/solana/pools/${pool}/ohlcv/${timeframe}` +
      `?aggregate=${aggregate}&limit=${limit}&currency=usd&token=${token}&include_empty_intervals=true`,
  );
  const now = Date.now();
  const since = now - RANGE_MS[range];
  const points: PricePoint[] = [];
  let oldest: { start: number; open: number | null } | null = null;
  for (const candle of data.data?.attributes?.ohlcv_list ?? []) {
    // [awal candle (detik), open, high, low, close, volume]
    const time = num(candle?.[0]);
    const open = positive(candle?.[1]);
    const high = num(candle?.[2]);
    const low = positive(candle?.[3]);
    const close = num(candle?.[4]);
    if (time === null || close === null || close <= 0) continue;
    const start = time * 1000;
    // Harga penutupan berlaku di akhir candle; candle yang masih berjalan: harga terakhirnya, per sekarang.
    // Math.max: jam HP yang terlambat tidak membuat titik ini mendahului awal candle-nya.
    const end = Math.max(start, Math.min(start + candleMs, now));
    if (end <= since) continue;
    points.push({
      time: end,
      price: close,
      high: Math.max(close, open ?? close, high ?? close),
      low: Math.min(close, open ?? close, low ?? close),
    });
    if (oldest === null || start < oldest.start) oldest = { start, open };
  }
  points.sort((x, y) => x.time - y.time);
  // Garis dimulai dari harga pembukaan candle tertua, di awal candle itu: perubahan harga di rentang ini
  // dihitung dari harga yang sama dengan yang tergambar.
  if (oldest !== null && oldest.open !== null) points.unshift({ time: oldest.start, price: oldest.open });
  return points;
}

/** Hari yang diminta ke /coins/{id}/market_chart per rentang: 1 hari = titik per 5 menit, 7 dan 30 hari = per jam. */
const COIN_CHART_DAYS: Record<ChartRange, string> = { '24h': '1', '7d': '7', '30d': '30' };
/** Titik grafik paling banyak; data yang lebih rapat diambil merata, titik terakhir selalu ikut. */
const MAX_CHART_POINTS = 150;

/**
 * Ambil `max` titik merata dari `points` (titik pertama dan terakhir selalu ikut). Tiap titik membawa
 * harga tertinggi/terendah titik-titik yang diwakilinya (sejak titik terpilih sebelumnya), supaya High
 * dan Low rentang itu tidak hilang saat grafiknya diperjarang.
 */
function thin(points: PricePoint[], max: number): PricePoint[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  const picked = Array.from({ length: max }, (_, i) => Math.round(i * step));
  return picked.map((index, i) => {
    let high = points[index].price;
    let low = high;
    for (let j = i === 0 ? 0 : picked[i - 1] + 1; j < index; j++) {
      high = Math.max(high, points[j].price);
      low = Math.min(low, points[j].price);
    }
    return { ...points[index], high, low };
  });
}

/**
 * Riwayat harga USD koin yang terdaftar di CoinGecko (gabungan semua pasar), urut dari yang terlama.
 * Dari /coins/{id}/market_chart; titik terakhirnya harga saat ini.
 */
export async function coinChart(id: string, range: ChartRange): Promise<PricePoint[]> {
  if (!isCoinId(id)) throw new Error('No price history for this coin.');
  const data = await cg<{ prices?: unknown[][] }>(
    `/coins/${id}/market_chart?vs_currency=usd&days=${COIN_CHART_DAYS[range]}`,
  );
  const points: PricePoint[] = [];
  for (const row of data.prices ?? []) {
    // [waktu (milidetik), harga]
    const time = num(row?.[0]);
    const price = num(row?.[1]);
    if (time !== null && price !== null && price > 0) points.push({ time, price });
  }
  return thin(
    points.sort((x, y) => x.time - y.time),
    MAX_CHART_POINTS,
  );
}
