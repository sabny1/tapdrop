import {
  COINGECKO_API_KEY,
  COINGECKO_DEMO_URL,
  COINGECKO_PRO_URL,
  LOCAL_CURRENCY,
  MIN_VOLUME_24H_USD,
} from './config';

type Tier = 'demo' | 'pro';
const SERVERS: Record<Tier, { url: string; header: string }> = {
  demo: { url: COINGECKO_DEMO_URL, header: 'x-cg-demo-api-key' },
  pro: { url: COINGECKO_PRO_URL, header: 'x-cg-pro-api-key' },
};
// Key Demo dan Pro bentuknya sama ("CG-..."), jadi mulai dari Demo lalu pindah otomatis
// kalau CoinGecko bilang key-nya milik server satunya:
// error_code 10010 = key Pro dipakai di server Demo, 10011 = key Demo di server Pro.
let tier: Tier = 'demo';

async function cg<T>(path: string, retried = false): Promise<T> {
  const { url, header } = SERVERS[tier];
  const headers: Record<string, string> = { accept: 'application/json' };
  if (COINGECKO_API_KEY) headers[header] = COINGECKO_API_KEY;
  const res = await fetch(`${url}${path}`, { headers });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const code = body?.error_code ?? body?.status?.error_code;
    if (!retried && COINGECKO_API_KEY && (code === 10010 || code === 10011)) {
      tier = code === 10010 ? 'pro' : 'demo';
      return cg<T>(path, true);
    }
    throw new Error(`CoinGecko error ${res.status}${code ? ` (${code})` : ''}`);
  }
  return res.json() as Promise<T>;
}

/** Harga 1 USDC dalam mata uang lokal, untuk menampilkan "≈ S$6.05". */
export async function usdcToLocal(): Promise<number> {
  const data = await cg<Record<string, Record<string, number>>>(
    `/simple/price?ids=usd-coin&vs_currencies=${LOCAL_CURRENCY}`,
  );
  const rate = data['usd-coin']?.[LOCAL_CURRENCY];
  if (typeof rate !== 'number') throw new Error(`No ${LOCAL_CURRENCY.toUpperCase()} exchange rate available`);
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
