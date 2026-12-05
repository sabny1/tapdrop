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

/** Chain id untuk Mobile Wallet Adapter. */
export const MWA_CHAIN = CLUSTER === 'mainnet' ? 'solana:mainnet' : 'solana:devnet';

/** USDC resmi Circle. Mint devnet beda dengan mainnet. */
export const USDC_MINT = new PublicKey(
  CLUSTER === 'mainnet'
    ? 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    : '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
);
export const USDC_DECIMALS = 6;

/** Wrapped SOL: Jupiter memakai mint ini untuk SOL native. */
export const WSOL_MINT = new PublicKey('So11111111111111111111111111111111111111112');

/** Jupiter cuma ada di mainnet. Di devnet, bayar hanya bisa pakai USDC. */
export const SWAP_ENABLED = CLUSTER === 'mainnet';
export const JUPITER_BASE_URL =
  process.env.EXPO_PUBLIC_JUPITER_BASE_URL || 'https://api.jup.ag/swap/v1';
export const JUPITER_API_KEY = process.env.EXPO_PUBLIC_JUPITER_API_KEY || '';

// CoinGecko punya dua server: key gratis (Demo) di api.coingecko.com, key Pro (berbayar
// atau dari program hackathon) di pro-api.coingecko.com. Jenis key dideteksi otomatis
// di coingecko.ts, jadi cukup isi EXPO_PUBLIC_COINGECKO_API_KEY.
export const COINGECKO_DEMO_URL = 'https://api.coingecko.com/api/v3';
export const COINGECKO_PRO_URL = 'https://pro-api.coingecko.com/api/v3';
export const COINGECKO_API_KEY = process.env.EXPO_PUBLIC_COINGECKO_API_KEY || '';

/** Mata uang lokal yang ditampilkan ke pembeli, kode CoinGecko (sgd, eur, jpy, usd, ...). */
export const LOCAL_CURRENCY = (process.env.EXPO_PUBLIC_LOCAL_CURRENCY || 'sgd').toLowerCase();

/** Aturan likuiditas: token ditolak kalau salah satu tidak terpenuhi. */
export const MIN_VOLUME_24H_USD = 100_000;
export const MAX_PRICE_IMPACT = 0.02; // 2%
export const SLIPPAGE_BPS = 50; // 0.5%

export const APP_IDENTITY = {
  name: 'Tapdrop',
  uri: 'https://example.com', // ganti dengan domain project kamu
  icon: 'favicon.ico',
};

/** Nama tampilan untuk mint populer (mainnet). Mint lain ditampilkan disingkat. */
export const KNOWN_SYMBOLS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU': 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
};

export function symbolFor(mint: string): string {
  return KNOWN_SYMBOLS[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}
