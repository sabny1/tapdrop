import { PublicKey } from '@solana/web3.js';

// Semua nilai bisa diganti lewat file .env (lihat .env.example).
export type Cluster = 'devnet' | 'mainnet';

export const CLUSTER: Cluster =
  process.env.EXPO_PUBLIC_CLUSTER === 'mainnet' ? 'mainnet' : 'devnet';

export const RPC_URL =
  process.env.EXPO_PUBLIC_RPC_URL ||
  (CLUSTER === 'mainnet'
    ? 'https://api.mainnet-beta.solana.com'
    : 'https://api.devnet.solana.com');

/**
 * RPC mainnet untuk halaman Assets. Isi wallet di sana cuma dibaca dari mainnet (tanpa transaksi),
 * karena token devnet tidak punya harga pasar di CoinGecko. Build mainnet memakai RPC_URL yang sama.
 */
export const MAINNET_RPC_URL =
  process.env.EXPO_PUBLIC_MAINNET_RPC_URL ||
  (CLUSTER === 'mainnet' ? RPC_URL : 'https://api.mainnet-beta.solana.com');

/** Chain id untuk Mobile Wallet Adapter. */
export const MWA_CHAIN = CLUSTER === 'mainnet' ? 'solana:mainnet' : 'solana:devnet';

/** USDC resmi Circle. Mint devnet beda dengan mainnet. */
export const USDC_MINT = new PublicKey(
  CLUSTER === 'mainnet'
    ? 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    : '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
);
export const USDC_DECIMALS = 6;

/** Alamat wallet publik, atau null kalau kosong / bukan alamat yang sah. */
function walletOrNull(value: string | undefined): PublicKey | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    return new PublicKey(text);
  } catch {
    return null;
  }
}

/**
 * Wallet penerima fee Tapdrop (1% dari bagian merchant, lihat fee.ts): cukup alamat publiknya. Kosong atau bukan
 * alamat yang sah = fee mati. Isinya harus sama di semua build: HP dengan wallet fee lain membayar penuh.
 */
export const FEE_WALLET = walletOrNull(process.env.EXPO_PUBLIC_FEE_WALLET);

/** Wrapped SOL: Jupiter memakai mint ini untuk SOL native. */
export const WSOL_MINT = new PublicKey('So11111111111111111111111111111111111111112');

/** Jupiter cuma ada di mainnet. Di devnet, bayar hanya bisa pakai USDC. */
export const SWAP_ENABLED = CLUSTER === 'mainnet';

/**
 * App tidak pernah memegang API key: semua nilai EXPO_PUBLIC_* ikut masuk ke APK dan bisa dibaca
 * siapa saja. Key CoinGecko dan Jupiter disimpan di proxy Tapdrop (folder proxy/, Cloudflare
 * Worker), dan EXPO_PUBLIC_API_PROXY_URL menunjuk ke sana. Kosong = panggil CoinGecko dan Jupiter
 * langsung tanpa key: cukup untuk development, tapi batas permintaannya kecil.
 */
const API_PROXY_URL = (process.env.EXPO_PUBLIC_API_PROXY_URL || '').trim().replace(/\/+$/, '');
/** Daftar toko cuma ada di proxy; kosong = fiturnya tidak tersedia di build ini. */
export const STORES_URL = API_PROXY_URL ? `${API_PROXY_URL}/stores` : '';
export const COINGECKO_BASE_URL = API_PROXY_URL
  ? `${API_PROXY_URL}/coingecko`
  : 'https://api.coingecko.com/api/v3';
// Swap API v1: /swap/v2/build belum mendukung ExactOut.
export const JUPITER_BASE_URL = API_PROXY_URL
  ? `${API_PROXY_URL}/jupiter`
  : 'https://api.jup.ag/swap/v1';
/**
 * Header untuk setiap permintaan ke CoinGecko/Jupiter. Proxy menolak (403) permintaan tanpa
 * x-tapdrop-client, supaya halaman web lain tidak bisa memakainya lewat browser pengunjungnya.
 */
export const API_HEADERS: Record<string, string> = API_PROXY_URL
  ? { accept: 'application/json', 'x-tapdrop-client': '1' }
  : { accept: 'application/json' };

/** Mata uang lokal yang ditampilkan ke pembeli, kode CoinGecko (sgd, eur, jpy, usd, ...). */
export const LOCAL_CURRENCY = (process.env.EXPO_PUBLIC_LOCAL_CURRENCY || 'sgd').toLowerCase();

/** Aturan likuiditas: token ditolak kalau salah satu tidak terpenuhi. */
export const MIN_VOLUME_24H_USD = 100_000;
export const MAX_PRICE_IMPACT = 0.02; // 2%
export const SLIPPAGE_BPS = 50; // 0.5%
// Batas kasar jumlah akun rute Jupiter (bawaan Jupiter 64). Transaksi pembayaran masih ketambahan ~6 akun
// (merchant, wallet fee, akun USDC keduanya, reference), jadi rutenya dibatasi biar tetap muat di 1232 byte
// dan di batas akun yang boleh dikunci satu transaksi.
export const JUPITER_MAX_ACCOUNTS = 40;

/**
 * Identitas app yang ditampilkan wallet saat meminta izin. `icon` relatif terhadap `uri`. Default:
 * repo GitHub Tapdrop, ikonnya assets/icon.png di branch main. EXPO_PUBLIC_APP_URL menggantinya
 * dengan situs sendiri (ikonnya assets/img/favicon.png di situs itu).
 */
const APP_URL = process.env.EXPO_PUBLIC_APP_URL;
export const APP_IDENTITY = APP_URL
  ? { name: 'Tapdrop', uri: APP_URL, icon: 'assets/img/favicon.png' }
  : { name: 'Tapdrop', uri: 'https://github.com/sabny1/tapdrop/', icon: 'raw/main/assets/icon.png' };

/** Nama tampilan untuk mint populer (mainnet). Mint lain ditampilkan disingkat. */
export const KNOWN_SYMBOLS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU': 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3: 'SKR', // token ekosistem Solana Mobile (Seeker)
};

export function symbolFor(mint: string): string {
  return KNOWN_SYMBOLS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}
