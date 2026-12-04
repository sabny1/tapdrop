import {
  COINGECKO_API_KEY,
  COINGECKO_BASE_URL,
  LOCAL_CURRENCY,
  MIN_VOLUME_24H_USD,
} from './config';

async function cg<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (COINGECKO_API_KEY) headers['x-cg-demo-api-key'] = COINGECKO_API_KEY;
  const res = await fetch(`${COINGECKO_BASE_URL}${path}`, { headers });
  if (!res.ok) throw new Error(`CoinGecko error ${res.status}`);
  return res.json() as Promise<T>;
}

/** Harga 1 USDC dalam mata uang lokal, untuk menampilkan "≈ S$6.05". */
export async function usdcToLocal(): Promise<number> {
  const data = await cg<Record<string, Record<string, number>>>(
    `/simple/price?ids=usd-coin&vs_currencies=${LOCAL_CURRENCY}`,
  );
  const rate = data['usd-coin']?.[LOCAL_CURRENCY];
  if (typeof rate !== 'number') throw new Error(`Kurs ${LOCAL_CURRENCY} tidak tersedia`);
  return rate;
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
    return { ok: false, reason: 'Token tidak terdaftar di CoinGecko.' };
  }
  const volume = info.usd_24h_vol ?? 0;
  if (volume < MIN_VOLUME_24H_USD) {
    return {
      ok: false,
      priceUsd: info.usd,
      volume24hUsd: volume,
      reason: `Volume 24 jam cuma $${Math.round(volume).toLocaleString()}, terlalu susah dijual.`,
    };
  }
  return { ok: true, priceUsd: info.usd, volume24hUsd: volume };
}
