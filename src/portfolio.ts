import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { skipToken, useQuery } from '@tanstack/react-query';
import { KNOWN_SYMBOLS, MAINNET_RPC_URL, WSOL_MINT, symbolFor } from './config';
import {
  COIN_BATCH,
  ONCHAIN_BATCH,
  coinChart,
  coinMarkets,
  isSolanaAddress,
  onchainPrices,
  onchainTokens,
  poolChart,
  type ChartRange,
  type CoinMarket,
  type OnchainPrice,
  type OnchainToken,
} from './coingecko';
import { friendlyError } from './errors';

// Halaman Assets: semua koin di wallet yang login, dibaca dari Solana mainnet (tanpa transaksi), dengan
// harga, perubahan 24 jam, dan grafik dari CoinGecko. Token devnet tidak punya harga pasar, jadi halaman
// ini selalu membaca mainnet walau pembayaran Tapdrop memakai devnet.
//
// Dua sumber harga:
// - Koin yang terdaftar di CoinGecko (SOL, USDC, BONK, ...): harga gabungan semua pasar (/simple/price)
//   dan grafik /coins/{id}/market_chart. Data on-chain mint populer bisa menyesatkan: "pool teratas"
//   Wrapped SOL pernah berupa pool dengan cadangan palsu yang harganya sudah 17 jam tidak bergerak.
// - Token lain (long-tail): harga dan grafik dari pool DEX (data on-chain CoinGecko). Harganya ditampilkan
//   tapi tidak dihitung di total, karena harga pool gampang dimainkan.

/** Id aset SOL native; token SPL memakai alamat mint-nya. Dipakai di route /assets/[id]. */
export const SOL_ID = 'sol';
/** Id koin CoinGecko untuk SOL native (mint Wrapped SOL punya id sendiri, "wrapped-solana"). */
const SOL_COIN_ID = 'solana';

/**
 * Paling banyak sekian token yang dicarikan datanya di CoinGecko (2 batch on-chain), SOL dan token populer
 * lebih dulu. Sisanya tampil sebagai "Not checked". Lebih dari ini makan jatah panggilan CoinGecko proxy.
 */
export const MAX_PRICED = 2 * ONCHAIN_BATCH;

/**
 * Token berharga DEX yang likuiditasnya di bawah ini (atau tidak diketahui) diberi label "Low liquidity":
 * harga dari pool sekecil itu gampang dimainkan (token spam sering "bernilai" jutaan dolar di pool kosong).
 */
export const MIN_LIQUIDITY_USD = 10_000;

const PORTFOLIO_FRESH_MS = 60_000;
/** Grafik dianggap masih baru selama ini, per rentang (ms). */
const CHART_FRESH_MS: Record<ChartRange, number> = { '24h': 60_000, '7d': 5 * 60_000, '30d': 30 * 60_000 };

/** Grafik harga dari koin CoinGecko (gabungan pasar) atau dari pool DEX teratas sebuah token. */
export type ChartSource = { kind: 'coin'; id: string } | { kind: 'pool'; pool: string; mint: string };

export type Asset = {
  id: string;
  /** Mint token ini (SOL native memakai mint Wrapped SOL). */
  mint: string;
  name: string;
  symbol: string;
  logo: string | null;
  amount: number;
  /**
   * Asal harga, grafik, dan data pasarnya. 'market': koin terdaftar di CoinGecko, gabungan semua pasar
   * yang dilacak CoinGecko. 'dex': token lain, dari pool DEX di Solana (data on-chain CoinGecko).
   */
  source: 'market' | 'dex';
  priceUsd: number | null;
  valueUsd: number | null;
  /** Perubahan harga 24 jam, persen. */
  change24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  /** Total likuiditas di pool DEX; cuma untuk harga 'dex'. */
  liquidityUsd: number | null;
  /** Harga 'dex' dengan likuiditas di bawah MIN_LIQUIDITY_USD (atau tidak diketahui). */
  lowLiquidity: boolean;
  /** Sumber grafik harga, atau null kalau tidak ada. */
  chart: ChartSource | null;
  /** Pool DEX teratas menurut CoinGecko (top_pools: likuiditas + volume 24 jam), untuk tautan GeckoTerminal. */
  topPool: string | null;
  coingeckoId: string | null;
  /** Datanya dicari di CoinGecko (false: di luar MAX_PRICED, jadi tidak ada nama, logo, atau harganya). */
  checked: boolean;
  /**
   * Data token CoinGecko (tokens/multi) untuk mint ini gagal dimuat, jadi belum ketahuan apakah koinnya
   * punya harga pasar: harganya (kalau ada) dari pool DEX dan tidak dijumlahkan. Selalu false untuk SOL
   * native (id koinnya sudah pasti) dan token yang tidak dicek.
   */
  idUnknown: boolean;
  /** Nama, logo, harga, atau grafiknya dari CoinGecko: halamannya perlu kredit CoinGecko. */
  fromCoinGecko: boolean;
};

export type Portfolio = {
  owner: string;
  /** Koin dengan harga pasar CoinGecko, urut dari nilai terbesar. Cuma ini yang dijumlahkan di total. */
  listed: Asset[];
  /** Harga DEX saja, atau tanpa harga: tampil terpisah, tidak dihitung di total. */
  others: Asset[];
  /** Token di luar MAX_PRICED yang tidak dicarikan datanya: totalnya bisa kurang dari isi wallet. */
  unchecked: Asset[];
  totalUsd: number;
  /** Perubahan nilai koin yang dipegang sekarang dalam 24 jam (USD), null kalau tidak ada datanya. */
  change24hUsd: number | null;
  /** NFT (token tanpa desimal) yang tidak ditampilkan. */
  collectibles: number;
  /** Harga (pasar atau DEX) atau id koin untuk mencarinya gagal dimuat: saldo tetap tampil, tanpa harga. */
  priceError: string | null;
  /**
   * Harga pasar atau id koin gagal dimuat: koin yang seharusnya dijumlahkan bisa hilang dari total. Harga DEX
   * yang gagal tidak termasuk, karena tidak pernah dijumlahkan.
   */
  countError: boolean;
};

let mainnet: Connection | null = null;

function mainnetConnection(): Connection {
  mainnet ??= new Connection(MAINNET_RPC_URL, 'confirmed');
  return mainnet;
}

type Holding = { id: string; mint: string; amount: number };

type ParsedTokenAccount = {
  mint?: unknown;
  tokenAmount?: { uiAmountString?: unknown; decimals?: unknown };
};

/** SOL dan semua token (SPL biasa + Token-2022) yang saldonya > 0, digabung per mint. */
async function readHoldings(owner: PublicKey): Promise<{ holdings: Holding[]; collectibles: number }> {
  const connection = mainnetConnection();
  const [lamports, classic, token2022] = await Promise.all([
    connection.getBalance(owner),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }),
  ]);

  const byMint = new Map<string, number>();
  let collectibles = 0;
  for (const { account } of [...classic.value, ...token2022.value]) {
    const info = (account.data.parsed as { info?: ParsedTokenAccount } | undefined)?.info;
    const mint = info?.mint;
    const amount = Number(info?.tokenAmount?.uiAmountString);
    if (!isSolanaAddress(mint) || !(amount > 0)) continue;
    // Tanpa desimal = NFT (atau sejenisnya): tidak punya harga pasar, cukup dihitung.
    if (info?.tokenAmount?.decimals === 0) {
      collectibles += 1;
      continue;
    }
    byMint.set(mint, (byMint.get(mint) ?? 0) + amount);
  }

  const holdings: Holding[] = [];
  if (lamports > 0) holdings.push({ id: SOL_ID, mint: WSOL_MINT.toBase58(), amount: lamports / LAMPORTS_PER_SOL });
  for (const [mint, amount] of byMint) holdings.push({ id: mint, mint, amount });
  return { holdings, collectibles };
}

/** Mint yang dicarikan harganya lebih dulu kalau tokennya lebih dari MAX_PRICED: SOL dan token populer. */
function pricePriority(mint: string): number {
  if (mint === WSOL_MINT.toBase58()) return 0;
  return KNOWN_SYMBOLS[mint] ? 1 : 2;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Gabungkan hasil per batch. Error pertama dikembalikan; batch yang berhasil tetap dipakai. */
function merge<T>(results: PromiseSettledResult<Map<string, T>>[]): { map: Map<string, T>; error: unknown } {
  const map = new Map<string, T>();
  let error: unknown = null;
  for (const r of results) {
    if (r.status === 'fulfilled') r.value.forEach((v, k) => map.set(k, v));
    else error ??= r.reason;
  }
  return { map, error };
}

/** Panggil `load` per batch (`size` item) untuk semua `items`, lalu gabungkan hasilnya (lihat merge). */
async function inBatches<T>(items: string[], size: number, load: (batch: string[]) => Promise<Map<string, T>>) {
  const batches = chunk(items, size);
  const results = await Promise.allSettled(batches.map(load));
  // Item yang batch-nya berhasil dijawab (walau item itu sendiri tidak ada di hasilnya).
  const answered = new Set(batches.flatMap((batch, i) => (results[i].status === 'fulfilled' ? batch : [])));
  return { ...merge(results), answered };
}

function uniqueSorted(items: string[]): string[] {
  return [...new Set(items)].sort();
}

/** Pesan untuk RPC mainnet yang gagal dibaca. RPC publik membatasi permintaan (429) saat ramai. */
function readError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (/\b429\b|too many requests/i.test(msg)) {
    return new Error('Solana mainnet is busy right now. Pull down to try again in a moment.');
  }
  return new Error(`Couldn’t read this wallet on Solana mainnet. ${friendlyError(e)}`);
}

export async function loadPortfolio(owner: string): Promise<Portfolio> {
  let read: Awaited<ReturnType<typeof readHoldings>>;
  try {
    read = await readHoldings(new PublicKey(owner));
  } catch (e) {
    throw readError(e);
  }
  const { holdings, collectibles } = read;

  // Mint yang dicarikan datanya (SOL dan token populer lebih dulu), urut alamat supaya URL tiap batch
  // sama setiap kali dimuat (kena cache proxy).
  const mints = [...new Set(holdings.map((h) => h.mint))].sort(
    (a, b) => pricePriority(a) - pricePriority(b) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const pricedMints = mints.slice(0, MAX_PRICED).sort();

  // 1. Nama, logo, pool teratas, dan id koin CoinGecko tiap token.
  const tokens = await inBatches<OnchainToken>(pricedMints, ONCHAIN_BATCH, onchainTokens);
  const coinId = (h: Holding): string | null =>
    h.id === SOL_ID ? SOL_COIN_ID : (tokens.map.get(h.mint)?.coingeckoId ?? null);

  // 2. Harga pasar untuk koin yang terdaftar, harga DEX untuk token lain (semua token kalau langkah 1 gagal).
  const ids = uniqueSorted(holdings.map(coinId).filter((id): id is string => id !== null));
  const noId = new Set(holdings.filter((h) => coinId(h) === null).map((h) => h.mint));
  const [markets, dex] = await Promise.all([
    inBatches<CoinMarket>(ids, COIN_BATCH, coinMarkets),
    inBatches<OnchainPrice>(
      pricedMints.filter((mint) => noId.has(mint)),
      ONCHAIN_BATCH,
      onchainPrices,
    ),
  ]);

  // Terdaftar: CoinGecko punya harga pasarnya, atau belum ketahuan karena permintaannya gagal. Id yang
  // dijawab tanpa harga (koin yang tidak aktif lagi, misalnya) diperlakukan seperti token lain: harga DEX.
  const isListed = (id: string): boolean => markets.map.has(id) || !markets.answered.has(id);
  const priceless = uniqueSorted(
    holdings
      .filter((h) => {
        const id = coinId(h);
        return id !== null && !isListed(id);
      })
      .map((h) => h.mint),
  );
  if (priceless.length > 0) {
    const more = await inBatches<OnchainPrice>(priceless, ONCHAIN_BATCH, onchainPrices);
    more.map.forEach((quote, mint) => dex.map.set(mint, quote));
    dex.error ??= more.error;
  }

  const looked = new Set(pricedMints);
  const assets = holdings.map((h): Asset => {
    const meta = tokens.map.get(h.mint);
    const id = coinId(h);
    const onMarket = id !== null && isListed(id);
    const market = onMarket ? markets.map.get(id) : undefined;
    const quote = onMarket ? undefined : dex.map.get(h.mint);
    const isSol = h.id === SOL_ID;
    const isWrappedSol = !isSol && h.mint === WSOL_MINT.toBase58();
    const symbol = isSol ? 'SOL' : isWrappedSol ? 'WSOL' : (meta?.symbol ?? symbolFor(h.mint));
    const data = market ?? quote;
    const priceUsd = data?.priceUsd ?? null;
    const liquidityUsd = quote?.liquidityUsd ?? null;
    const topPool = meta?.topPool ?? null;
    const chart: ChartSource | null = onMarket
      ? { kind: 'coin', id }
      : topPool
        ? { kind: 'pool', pool: topPool, mint: h.mint }
        : null;
    return {
      id: h.id,
      mint: h.mint,
      name: isSol ? 'Solana' : (meta?.name ?? symbol),
      symbol,
      logo: meta?.imageUrl ?? null,
      amount: h.amount,
      source: onMarket ? 'market' : 'dex',
      priceUsd,
      valueUsd: priceUsd === null ? null : priceUsd * h.amount,
      change24h: data?.change24h ?? null,
      marketCapUsd: data?.marketCapUsd ?? null,
      volume24hUsd: data?.volume24hUsd ?? null,
      liquidityUsd,
      lowLiquidity:
        quote !== undefined && priceUsd !== null && !(liquidityUsd !== null && liquidityUsd >= MIN_LIQUIDITY_USD),
      chart,
      topPool,
      coingeckoId: id,
      checked: looked.has(h.mint),
      idUnknown: h.id !== SOL_ID && looked.has(h.mint) && !tokens.answered.has(h.mint),
      fromCoinGecko: meta !== undefined || data !== undefined || chart !== null,
    };
  });
  const idUnknown = assets.some((a) => a.idUnknown);
  // Harga yang gagal lebih penting dari id koin yang gagal. tokens/multi yang gagal tanpa token yang idUnknown
  // (wallet berisi SOL saja: cuma logo SOL yang dicari) tidak membuat harga apa pun hilang.
  const failure = markets.error ?? dex.error ?? (idUnknown ? tokens.error : null);

  // Total cuma menghitung harga pasar CoinGecko. Harga DEX tetap ditampilkan tapi tidak dijumlahkan:
  // likuiditas pool bisa dipalsukan juga (pool "MONERO / SOL" tercatat punya cadangan $1,85 miliar).
  const counted = (a: Asset) => a.source === 'market' && a.valueUsd !== null;
  const listed = assets.filter(counted).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const others = assets
    .filter((a) => a.checked && !counted(a))
    .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || a.symbol.localeCompare(b.symbol));
  const unchecked = assets.filter((a) => !a.checked && !counted(a)).sort((a, b) => a.symbol.localeCompare(b.symbol));

  let totalUsd = 0;
  let change24hUsd: number | null = null;
  for (const a of listed) {
    const value = a.valueUsd ?? 0;
    totalUsd += value;
    if (a.change24h !== null && a.change24h > -100) {
      // Nilai 24 jam lalu untuk jumlah koin yang sama: value / (1 + perubahan).
      change24hUsd = (change24hUsd ?? 0) + value - value / (1 + a.change24h / 100);
    }
  }

  return {
    owner,
    listed,
    others,
    unchecked,
    totalUsd,
    change24hUsd,
    collectibles,
    priceError: failure ? friendlyError(failure) : null,
    // Id koin yang gagal dimuat juga: koin terdaftar seperti USDC jadi token DEX yang tidak dijumlahkan.
    countError: Boolean(markets.error) || idUnknown,
  };
}

/** Isi wallet `owner` di mainnet beserta harganya, dipakai bersama halaman Assets dan detail koin. */
export function usePortfolio(owner: string | null) {
  return useQuery({
    queryKey: ['portfolio', MAINNET_RPC_URL, owner],
    queryFn: owner ? () => loadPortfolio(owner) : skipToken,
    staleTime: PORTFOLIO_FRESH_MS,
  });
}

/** Satu aset dari portofolio, atau undefined kalau (sudah) tidak ada di wallet. */
export function findAsset(portfolio: Portfolio | undefined, id: string): Asset | undefined {
  if (!portfolio) return undefined;
  return [portfolio.listed, portfolio.others, portfolio.unchecked].flat().find((a) => a.id === id);
}

function loadChart(source: ChartSource, range: ChartRange) {
  return source.kind === 'coin' ? coinChart(source.id, range) : poolChart(source.pool, source.mint, range);
}

/** Riwayat harga satu aset untuk rentang `range`, dari sumber grafiknya (Asset.chart). */
export function useAssetChart(asset: Asset | undefined, range: ChartRange) {
  const source = asset?.chart ?? null;
  return useQuery({
    queryKey: ['coingecko', 'chart', source, range],
    queryFn: source ? () => loadChart(source, range) : skipToken,
    staleTime: CHART_FRESH_MS[range],
  });
}
