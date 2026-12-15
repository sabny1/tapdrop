// Proxy API Tapdrop (Cloudflare Worker).
//
// APK Tapdrop tidak membawa API key apa pun. Key CoinGecko dan Jupiter disimpan di sini sebagai
// secret Worker (lihat wrangler.jsonc), dan app memanggil proxy ini lewat EXPO_PUBLIC_API_PROXY_URL.
// Proxy ini sengaja sempit: cuma endpoint yang dipakai app, setiap parameter diperiksa, dan request
// ke CoinGecko/Jupiter disusun ulang di sini, jadi tidak bisa dipakai sebagai proxy umum untuk key kita.
//
// Batas di bawah (cache, batas per IP, jatah panggilan per menit) disimpan di memori Worker, jadi
// berlaku per isolate, bukan global. Itu membatasi laju panggilan dan mencegah satu klien memonopoli
// jatahnya, tapi tidak menjaga kuota bulanan key dari penyerang dengan banyak IP. Kalau itu terjadi,
// ganti key-nya (wrangler secret put).

const COINGECKO = {
  // Key Demo (gratis) dan Pro/Analyst bentuknya sama ("CG-..."), tapi servernya beda.
  demo: { base: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' },
  pro: { base: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' },
};
// Swap API v1 dipertahankan karena /swap/v2/build belum mendukung ExactOut.
const JUPITER = 'https://api.jup.ag/swap/v1';

/** Jawaban CoinGecko yang berhasil dipakai ulang selama ini (ms). */
const FRESH_MS = 60_000;
/** Jawaban yang sudah kedaluwarsa masih dipakai selama ini kalau CoinGecko sedang gagal (ms). */
const STALE_MS = 10 * 60_000;
const MAX_REMEMBERED = 500;
/** Batas request per klien (IP, atau IPv6 /64) per menit; ikut naik kalau jatah panggilan dinaikkan (requestLimit). */
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 10_000;
/** Panggilan ke CoinGecko / Jupiter per menit untuk semua pengguna bersama (bisa diubah lewat vars). */
const DEFAULT_CALLS_PER_MIN = 30;
/**
 * Satu klien (IP, atau IPv6 /64) boleh memakai paling banyak 1/CLIENT_SHARE dari jatah itu, tapi minimal
 * MIN_CLIENT_CALLS: satu pembayaran butuh dua panggilan ke layanan yang sama (quote + instruksi swap,
 * atau kurs + cek likuiditas).
 */
const CLIENT_SHARE = 3;
const MIN_CLIENT_CALLS = 2;
/** 1/PAYMENT_RESERVE dari jatah bersama tidak boleh dipakai panggilan halaman Assets (lihat takeCall). */
const PAYMENT_RESERVE = 3;
const UPSTREAM_TIMEOUT_MS = 10_000;
// fetch di Workers tidak mengirim User-Agent sendiri, dan CoinGecko menolak (403) request tanpa itu.
const USER_AGENT = 'Tapdrop-proxy/1.0 (Cloudflare Worker)';
/** Body swap-instructions (quote Jupiter + alamat wallet) normalnya cuma beberapa KB. */
const MAX_BODY_BYTES = 64 * 1024;
// Header yang selalu dikirim app. Browser tidak bisa mengirimnya ke situs lain tanpa izin CORS (yang
// tidak pernah diberikan proxy ini), jadi halaman web orang lain tidak bisa memakai key kita lewat
// browser pengunjungnya (<img>, form, fetch no-cors). Bukan rahasia: script biasa tetap bisa mengirimnya.
const CLIENT_HEADER = 'x-tapdrop-client';

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // base58, alamat/mint Solana
const CURRENCY = /^[a-z]{3,4}$/; // kode mata uang CoinGecko: sgd, eur, usd, sats, ...
const AMOUNT = /^[1-9][0-9]{0,19}$/; // satuan terkecil token (u64)
const BPS = /^[0-9]{1,5}$/;
const MAX_ACCOUNTS = /^[1-9][0-9]?$/; // 1-99; batas atasnya 64 dicek terpisah

const ROUTES = new Map([
  // Halaman status boleh dibuka di browser.
  ['/', { method: 'GET', open: true, handle: status }],
  ['/coingecko/simple/price', { method: 'GET', handle: simplePrice }],
  ['/coingecko/simple/token_price/solana', { method: 'GET', handle: tokenPrice }],
  ['/jupiter/quote', { method: 'GET', handle: jupiterQuote }],
  ['/jupiter/swap-instructions', { method: 'POST', handle: swapInstructions }],
  // Daftar toko merchant (disimpan di Durable Object `Stores`, di bawah).
  ['/stores', { method: 'GET', handle: stores }],
  ['/stores/mine', { method: 'GET', handle: stores }],
  ['/stores/save', { method: 'POST', handle: stores }],
  ['/stores/remove', { method: 'POST', handle: stores }],
]);

// Endpoint on-chain CoinGecko (halaman Assets) menaruh alamat di path, jadi dicocokkan per awalan.
// Sisa path setelah awalan (`rest`) diperiksa ketat oleh handler-nya, lalu path ke CoinGecko disusun ulang.
const PREFIX_ROUTES = [
  ['/coingecko/onchain/networks/solana/tokens/multi/', { method: 'GET', handle: onchainTokens }],
  ['/coingecko/onchain/simple/networks/solana/token_price/', { method: 'GET', handle: onchainTokenPrice }],
  ['/coingecko/onchain/networks/solana/pools/', { method: 'GET', handle: poolOhlcv }],
  ['/coingecko/coins/', { method: 'GET', handle: marketChart }],
];

/** Route untuk path ini dan sisa path setelah awalannya, atau null kalau tidak ada. */
function findRoute(pathname) {
  const exact = ROUTES.get(pathname);
  if (exact) return { route: exact, rest: '' };
  for (const [prefix, route] of PREFIX_ROUTES) {
    if (pathname.startsWith(prefix)) return { route, rest: pathname.slice(prefix.length) };
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const found = findRoute(url.pathname);
    if (!found) return error(404, 'Not found');
    const { route, rest } = found;
    if (request.method !== route.method) return error(405, 'Method not allowed', { allow: route.method });
    if (!route.open && request.headers.get(CLIENT_HEADER) !== '1') return error(403, 'Forbidden');
    const client = withinRateLimit(request, requestLimit(env));
    if (client === null) return error(429, 'Too many requests', { 'retry-after': '60' });
    try {
      return await route.handle(url.searchParams, request, env, client, rest);
    } catch (e) {
      // CoinGecko/Jupiter tidak bisa dihubungi atau kelamaan. Detailnya cuma ke log Worker.
      console.error('upstream failed:', e?.name, e?.message);
      const timedOut = e?.name === 'TimeoutError';
      return error(timedOut ? 504 : 502, timedOut ? 'Upstream timed out' : 'Upstream unavailable');
    }
  },
};

/** Untuk dicek setelah deploy: key mana yang sudah dipasang (nilainya tidak pernah ditampilkan). */
function status(_query, _request, env) {
  return json(200, {
    ok: true,
    coingeckoKey: Boolean(env.COINGECKO_API_KEY),
    coingeckoPlan: env.COINGECKO_PLAN === 'pro' ? 'pro' : 'demo',
    jupiterKey: Boolean(env.JUPITER_API_KEY),
  });
}

// ---------------------------------------------------------------------------------------------
// CoinGecko

const COIN_ID = /^[a-z0-9][a-z0-9-]{0,99}$/; // id koin CoinGecko: solana, usd-coin, ...
/** Paling banyak sekian id koin per permintaan harga pasar (halaman Assets). */
const MAX_COIN_IDS = 50;
const MARKET_INCLUDES = ['include_market_cap', 'include_24hr_vol', 'include_24hr_change'];

/**
 * /simple/price, dua bentuk yang dipakai app:
 * - kurs USDC ke mata uang lokal: ids=usd-coin&vs_currencies=<kode>;
 * - harga pasar USD beberapa koin (halaman Assets): ids=<id,...>&vs_currencies=usd plus tiga include.
 */
function simplePrice(query, _request, env, client) {
  const ids = query.get('ids') ?? '';
  const currency = query.get('vs_currencies') ?? '';
  if (!MARKET_INCLUDES.some((name) => query.has(name))) {
    if (ids !== 'usd-coin' || !CURRENCY.test(currency)) return error(400, 'Unsupported price request');
    return coingecko(`/simple/price?ids=usd-coin&vs_currencies=${currency}`, env, client);
  }
  const list = ids.split(',');
  if (
    list.length > MAX_COIN_IDS ||
    !list.every((id) => COIN_ID.test(id)) ||
    currency !== 'usd' ||
    !MARKET_INCLUDES.every((name) => query.get(name) === 'true')
  ) {
    return error(400, 'Unsupported price request');
  }
  // Diurutkan tanpa duplikat: urutan id tidak mengubah jawaban, dan URL yang sama kena cache.
  const includes = MARKET_INCLUDES.map((name) => `${name}=true`).join('&');
  return coingecko(`/simple/price?ids=${[...new Set(list)].sort().join(',')}&vs_currencies=usd&${includes}`, env, client, {
    optional: true,
  });
}

/** Harga dan volume 24 jam satu token Solana, untuk cek likuiditas sebelum swap. */
function tokenPrice(query, _request, env, client) {
  const mint = query.get('contract_addresses') ?? '';
  if (
    !ADDRESS.test(mint) ||
    query.get('vs_currencies') !== 'usd' ||
    query.get('include_24hr_vol') !== 'true'
  ) {
    return error(400, 'Unsupported token price request');
  }
  return coingecko(
    `/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_24hr_vol=true`,
    env,
    client,
  );
}

/** Paling banyak sekian alamat per permintaan on-chain (batas CoinGecko untuk tokens/multi dan token_price). */
const MAX_ONCHAIN_ADDRESSES = 30;

/** Alamat-alamat dipisah koma (1 sampai MAX_ONCHAIN_ADDRESSES), atau null kalau ada yang tidak sah. */
function addressList(text) {
  const list = text.split(',');
  if (list.length > MAX_ONCHAIN_ADDRESSES || !list.every((a) => ADDRESS.test(a))) return null;
  return list;
}

/** Nama, simbol, logo, dan pool DEX teratas beberapa token Solana (halaman Assets). */
function onchainTokens(_query, _request, env, client, rest) {
  const list = addressList(rest);
  if (!list) return error(400, 'Unsupported token request');
  return coingecko(`/onchain/networks/solana/tokens/multi/${list.join(',')}`, env, client, { optional: true });
}

const ONCHAIN_PRICE_INCLUDES = [
  'include_market_cap',
  'include_24hr_vol',
  'include_24hr_price_change',
  'include_total_reserve_in_usd',
];

/** Harga USD, perubahan 24 jam, market cap, volume, dan likuiditas beberapa token Solana (halaman Assets). */
function onchainTokenPrice(query, _request, env, client, rest) {
  const list = addressList(rest);
  if (!list || !ONCHAIN_PRICE_INCLUDES.every((name) => query.get(name) === 'true')) {
    return error(400, 'Unsupported token price request');
  }
  const includes = ONCHAIN_PRICE_INCLUDES.map((name) => `${name}=true`).join('&');
  return coingecko(`/onchain/simple/networks/solana/token_price/${list.join(',')}?${includes}`, env, client, {
    optional: true,
  });
}

const OHLCV_PATH = /^([1-9A-HJ-NP-Za-km-z]{32,44})\/ohlcv\/(minute|hour|day)$/;
/** Ukuran candle yang boleh diminta per timeframe: yang dipakai grafik app, plus sedikit cadangan. */
const OHLCV_AGGREGATES = { minute: ['1', '5', '15'], hour: ['1', '4', '12'], day: ['1'] };
const OHLCV_MAX_LIMIT = 100;
const COUNT = /^[1-9][0-9]{0,2}$/;
/** Lama grafik dipakai ulang per timeframe (ms): candle jam-an dan harian jarang berubah. */
const OHLCV_FRESH_MS = { minute: 60_000, hour: 5 * 60_000, day: 30 * 60_000 };

/** Riwayat harga (OHLCV) satu token di satu pool DEX, untuk grafik di halaman detail koin. */
function poolOhlcv(query, _request, env, client, rest) {
  const match = OHLCV_PATH.exec(rest);
  const aggregate = query.get('aggregate') ?? '';
  const limit = query.get('limit') ?? '';
  const token = query.get('token') ?? '';
  // Interval tanpa transaksi ikut dikirim (isinya harga penutupan sebelumnya): pool sepi tampil datar.
  const empty = query.get('include_empty_intervals');
  if (
    !match ||
    !OHLCV_AGGREGATES[match[2]].includes(aggregate) ||
    !COUNT.test(limit) ||
    Number(limit) > OHLCV_MAX_LIMIT ||
    query.get('currency') !== 'usd' ||
    !ADDRESS.test(token) ||
    (empty !== null && empty !== 'true')
  ) {
    return error(400, 'Unsupported chart request');
  }
  const [, pool, timeframe] = match;
  return coingecko(
    `/onchain/networks/solana/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}&currency=usd&token=${token}` +
      (empty === 'true' ? '&include_empty_intervals=true' : ''),
    env,
    client,
    { freshMs: OHLCV_FRESH_MS[timeframe], optional: true },
  );
}

const MARKET_CHART_PATH = /^([a-z0-9][a-z0-9-]{0,99})\/market_chart$/;
/** Rentang grafik koin yang dipakai app (hari) dan lama jawabannya dipakai ulang (ms). */
const MARKET_CHART_DAYS = new Map([
  ['1', 60_000],
  ['7', 5 * 60_000],
  ['30', 30 * 60_000],
]);

/** Riwayat harga USD satu koin CoinGecko (gabungan pasar), untuk grafik di halaman detail koin. */
function marketChart(query, _request, env, client, rest) {
  const match = MARKET_CHART_PATH.exec(rest);
  const days = query.get('days') ?? '';
  if (!match || query.get('vs_currency') !== 'usd' || !MARKET_CHART_DAYS.has(days)) {
    return error(400, 'Unsupported chart request');
  }
  return coingecko(
    `/coins/${match[1]}/market_chart?vs_currency=usd&days=${days}`,
    env,
    client,
    { freshMs: MARKET_CHART_DAYS.get(days), optional: true },
  );
}

/** Jawaban 200 per path+query (semua pengguna app berbagi), urut dari yang paling lama disimpan. */
const remembered = new Map();
/**
 * Batas total panjang body di `remembered` (karakter), selain batas jumlah entrinya: grafik 30 hari
 * satu koin saja sekitar 75 KB, dan memori satu isolate Worker cuma 128 MB.
 */
const MAX_REMEMBERED_SIZE = 8 * 1024 * 1024;
let rememberedSize = 0;

/**
 * `freshMs`: lama jawaban yang berhasil dipakai ulang (default FRESH_MS). `optional`: panggilan halaman
 * Assets, yang tidak boleh memakai jatah yang disisakan untuk pembayaran (lihat takeCall).
 */
async function coingecko(pathAndQuery, env, client, { freshMs = FRESH_MS, optional = false } = {}) {
  const now = Date.now();
  const cached = remembered.get(pathAndQuery);
  if (cached && now < cached.expires) return respond(cached.reply, maxAge(cached.expires - now));
  // Jawaban yang baru kedaluwarsa dipakai lagi kalau CoinGecko sedang menolak, gagal, atau jatahnya
  // habis: lebih baik harga 2 menit lalu daripada pembayaran gagal.
  const stale = cached && now - cached.expires < STALE_MS ? cached.reply : null;

  if (!takeCall('coingecko', env.COINGECKO_CALLS_PER_MIN, client, optional)) {
    return stale ? respond(stale, 'no-store') : error(429, 'Too many requests', { 'retry-after': '60' });
  }
  let reply;
  try {
    reply = await askCoingecko(pathAndQuery, env, optional);
  } catch (e) {
    if (stale) return respond(stale, 'no-store');
    throw e;
  }
  if (reply.status === 200) {
    remember(pathAndQuery, reply, freshMs);
    return respond(reply, maxAge(freshMs));
  }
  return respond(stale ?? reply, 'no-store');
}

/** Cache-Control untuk jawaban yang masih baru selama `ms` lagi. */
function maxAge(ms) {
  return `public, max-age=${Math.max(1, Math.ceil(ms / 1000))}`;
}

// Server CoinGecko yang cocok dengan key, diingat per isolate. Mulai dari COINGECKO_PLAN (wrangler.jsonc),
// lalu pindah kalau CoinGecko bilang key-nya milik server satunya: 10010 = key Pro di server Demo,
// 10011 = key Demo di server Pro.
let tier;

async function askCoingecko(pathAndQuery, env, optional) {
  const key = env.COINGECKO_API_KEY;
  tier ??= env.COINGECKO_PLAN === 'pro' ? 'pro' : 'demo';
  const used = tier;
  let reply = await callCoingecko(pathAndQuery, key, used);
  if (key && reply.status !== 200) {
    const code = errorCode(reply.body);
    const owner = code === 10010 ? 'pro' : code === 10011 ? 'demo' : undefined;
    if (owner && owner !== used) {
      tier = owner;
      // Kesalahan setelan proxy, bukan pemakaian klien: cuma dihitung di jatah bersama, supaya dua
      // panggilan minimal milik klien (kurs + cek likuiditas) tetap utuh.
      if (takeCall('coingecko', env.COINGECKO_CALLS_PER_MIN, null, optional)) {
        reply = await callCoingecko(pathAndQuery, key, owner);
      }
    }
  }
  return reply;
}

function callCoingecko(pathAndQuery, key, which) {
  // Tanpa key: server publik (Demo) tanpa header, batasnya kecil.
  const server = COINGECKO[key ? which : 'demo'];
  const headers = { accept: 'application/json' };
  if (key) headers[server.header] = key;
  return upstream(server.base + pathAndQuery, { headers });
}

function remember(pathAndQuery, reply, freshMs) {
  // Dihapus dulu supaya pindah ke ujung Map: entri pertama selalu yang paling lama disimpan.
  forget(pathAndQuery);
  const size = reply.body.length;
  if (size > MAX_REMEMBERED_SIZE) return;
  while (remembered.size >= MAX_REMEMBERED || rememberedSize + size > MAX_REMEMBERED_SIZE) {
    forget(remembered.keys().next().value);
  }
  remembered.set(pathAndQuery, { reply, expires: Date.now() + freshMs });
  rememberedSize += size;
}

function forget(pathAndQuery) {
  const entry = remembered.get(pathAndQuery);
  if (!entry) return;
  remembered.delete(pathAndQuery);
  rememberedSize -= entry.reply.body.length;
}

/** error_code CoinGecko, di akar body atau di dalam `status`. */
function errorCode(body) {
  try {
    const data = JSON.parse(body);
    return data?.error_code ?? data?.status?.error_code;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// Jupiter

/** Quote Jupiter. App memakai ExactOut: merchant menerima tepat sejumlah USDC. */
function jupiterQuote(query, _request, env, client) {
  const inputMint = query.get('inputMint') ?? '';
  const outputMint = query.get('outputMint') ?? '';
  const amount = query.get('amount') ?? '';
  const swapMode = query.get('swapMode') ?? '';
  const slippageBps = query.get('slippageBps') ?? '';
  // Opsional (app lama tidak mengirimnya): batas akun rute, biar transaksi app (swap + transfer USDC + fee) muat.
  const maxAccounts = query.get('maxAccounts');
  if (
    !ADDRESS.test(inputMint) ||
    !ADDRESS.test(outputMint) ||
    !AMOUNT.test(amount) ||
    (swapMode !== 'ExactIn' && swapMode !== 'ExactOut') ||
    !BPS.test(slippageBps) ||
    Number(slippageBps) > 10_000 ||
    (maxAccounts !== null && !(MAX_ACCOUNTS.test(maxAccounts) && Number(maxAccounts) <= 64))
  ) {
    return error(400, 'Unsupported quote request');
  }
  const params = new URLSearchParams({ inputMint, outputMint, amount, swapMode, slippageBps });
  if (maxAccounts !== null) params.set('maxAccounts', maxAccounts);
  return jupiter(`/quote?${params}`, { method: 'GET' }, env, client);
}

/** Instruksi swap mentah untuk sebuah quote (app menambahkan transfer USDC + reference sendiri). */
async function swapInstructions(_query, request, env, client) {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return error(415, 'Body must be application/json');
  }
  const text = await readBody(request, MAX_BODY_BYTES);
  if (text === null) return error(413, 'Request too large');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, 'Body must be JSON');
  }
  const quote = body?.quoteResponse;
  const user = body?.userPublicKey;
  if (
    typeof quote !== 'object' ||
    quote === null ||
    Array.isArray(quote) ||
    typeof user !== 'string' ||
    !ADDRESS.test(user)
  ) {
    return error(400, 'Unsupported swap request');
  }
  // Disusun ulang dengan opsi yang sama persis seperti app (jupiter.ts); field lain dari klien dibuang.
  const forwarded = JSON.stringify({
    quoteResponse: quote,
    userPublicKey: user,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
  });
  return jupiter(
    '/swap-instructions',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: forwarded },
    env,
    client,
  );
}

async function jupiter(pathAndQuery, init, env, client) {
  if (!takeCall('jupiter', env.JUPITER_CALLS_PER_MIN, client)) {
    return error(429, 'Too many requests', { 'retry-after': '60' });
  }
  const headers = { accept: 'application/json', ...init.headers };
  // Tanpa key Jupiter tetap menjawab, tapi batasnya kecil dan IP Cloudflare dipakai bersama.
  if (env.JUPITER_API_KEY) headers['x-api-key'] = env.JUPITER_API_KEY;
  return respond(await upstream(JUPITER + pathAndQuery, { ...init, headers }), 'no-store');
}

// ---------------------------------------------------------------------------------------------
// Daftar toko
//
// Satu toko per wallet. Pendaftaran pertama ditandatangani wallet merchant (ed25519) dan sekalian
// menitipkan key acak dari HP itu; perubahan berikutnya (termasuk buka/tutup) cukup pakai key itu,
// jadi wallet tidak perlu dibuka tiap kali. Yang disimpan cuma hash key-nya.

const STORE_TYPES = new Set(['food', 'grocery', 'fashion', 'services', 'other']);
const STORE_KEY = /^[0-9a-f]{64}$/;
const MAX_STORES = 500;
const MAX_STORE_BODY_BYTES = 4096;
/** Tanda tangan pendaftaran cuma berlaku sekitar waktu dibuat. */
const SIGN_WINDOW_MS = 10 * 60_000;

async function stores(_query, request, env) {
  if (!env.STORES) return error(503, 'The store list isn\u2019t available yet');
  let body;
  if (request.method === 'POST') {
    body = await readBody(request, MAX_STORE_BODY_BYTES);
    if (body === null) return error(413, 'Request too large');
  }
  const url = new URL(request.url);
  const object = env.STORES.get(env.STORES.idFromName('all'));
  return object.fetch(`https://stores${url.pathname}${url.search}`, { method: request.method, body });
}

/** Satu-satunya tempat daftar toko disimpan (didaftarkan di wrangler.jsonc). */
export class Stores {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/stores') {
      const all = await this.storage.list({ prefix: 'store:', limit: MAX_STORES });
      const list = [];
      for (const [key, record] of all) list.push(await publicStore(key.slice('store:'.length), record));
      return json(200, { stores: list });
    }
    if (url.pathname === '/stores/mine') {
      const wallet = url.searchParams.get('wallet') ?? '';
      if (!ADDRESS.test(wallet)) return error(400, 'Invalid wallet');
      const record = await this.storage.get(`store:${wallet}`);
      return json(200, { store: record ? await publicStore(wallet, record) : null });
    }

    let body;
    try {
      body = JSON.parse(await request.text());
    } catch {
      return error(400, 'Invalid request');
    }
    const wallet = typeof body?.wallet === 'string' && ADDRESS.test(body.wallet) ? body.wallet : null;
    if (!wallet || typeof body.key !== 'string' || !STORE_KEY.test(body.key)) return error(400, 'Invalid request');
    const current = await this.storage.get(`store:${wallet}`);
    const keyHash = await sha256(body.key);

    if (url.pathname === '/stores/remove') {
      if (current && current.keyHash !== keyHash) return error(401, 'Sign with your wallet again');
      await this.storage.delete(`store:${wallet}`);
      return json(200, { ok: true });
    }

    const store = readStore(body.store);
    if (!store) return error(400, 'Check the store details');
    if (body.signature !== undefined) {
      if (!(await signedByWallet(wallet, store.name, body.signedAt, body.signature))) {
        return error(401, 'Wallet signature didn\u2019t match. Check the phone\u2019s date and time, then try again.');
      }
    } else if (current?.keyHash !== keyHash) {
      return error(401, 'Sign with your wallet again');
    }
    if (!current && (await this.storage.list({ prefix: 'store:', limit: MAX_STORES })).size >= MAX_STORES) {
      return error(503, 'The store list is full');
    }
    const record = { ...store, keyHash, updatedAt: Date.now() };
    await this.storage.put(`store:${wallet}`, record);
    return json(200, { store: await publicStore(wallet, record) });
  }
}

/** Isian toko yang sudah dirapikan, atau null kalau ada yang tidak masuk akal. */
function readStore(input) {
  const text = (value, max) => {
    if (typeof value !== 'string') return null;
    const clean = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ').trim();
    return clean && clean.length <= max ? clean : null;
  };
  const coordinate = (value, max) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max;
  const name = text(input?.name, 40);
  const address = text(input?.address, 120);
  if (!name || !address || !STORE_TYPES.has(input.type) || typeof input.open !== 'boolean') return null;
  if (!coordinate(input.lat, 90) || !coordinate(input.lng, 180)) return null;
  return { name, type: input.type, address, lat: input.lat, lng: input.lng, open: input.open };
}

/** Yang boleh dilihat siapa saja: tanpa alamat wallet dan tanpa hash key. */
async function publicStore(wallet, { name, type, address, lat, lng, open }) {
  return { id: (await sha256(wallet)).slice(0, 16), name, type, address, lat, lng, open };
}

/** Sama persis dengan storeMessage() di app (src/stores.ts). */
async function signedByWallet(wallet, name, signedAt, signature) {
  if (!Number.isSafeInteger(signedAt) || Math.abs(Date.now() - signedAt) > SIGN_WINDOW_MS) return false;
  const message = `Tapdrop: register my store\nStore: ${name}\nWallet: ${wallet}\nTime: ${new Date(signedAt).toISOString()}`;
  try {
    const bytes = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
    const publicKey = await crypto.subtle.importKey('raw', base58Bytes(wallet), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, publicKey, bytes, new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Alamat Solana (base58) ke 32 byte. Hurufnya sudah diperiksa regex ADDRESS. */
function base58Bytes(address) {
  let number = 0n;
  for (const char of address) number = number * 58n + BigInt(BASE58.indexOf(char));
  const bytes = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    bytes[i] = Number(number & 255n);
    number >>= 8n;
  }
  return bytes;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------------------------
// Pembantu

/** Panggil CoinGecko/Jupiter. Header jawaban mereka tidak diteruskan, cuma status dan isinya. */
async function upstream(url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { 'user-agent': USER_AGENT, ...init.headers },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  return {
    status: res.status,
    type: res.headers.get('content-type') || 'application/json',
    body: await res.text(),
  };
}

/** Baca body sampai `limit` byte. null kalau lebih besar (sisanya tidak dibaca). */
async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

// Jatah panggilan ke luar per layanan per menit, untuk semua klien bersama: membatasi laju panggilan
// dengan key kita, juga dari klien yang memakai banyak IP atau parameter acak (setiap mint baru
// melewati cache). Satu klien cuma boleh memakai sebagian jatah, supaya klien lain tetap kebagian.
// Bagian itu dihitung di menit jatah ini sendiri (byClient dikosongkan bersama jatahnya), bukan di
// catatan per IP saat request datang: request yang body-nya lambat tetap terhitung di menit
// panggilannya. Semua HP di balik satu IP (Wi-Fi toko, NAT operator) terhitung satu klien.
const calls = {
  coingecko: { start: 0, used: 0, byClient: new Map() },
  jupiter: { start: 0, used: 0, byClient: new Map() },
};

/** Jatah panggilan per menit ke satu layanan, dari vars (`*_CALLS_PER_MIN`) atau default. */
function callLimit(configured) {
  return Number(configured) > 0 ? Number(configured) : DEFAULT_CALLS_PER_MIN;
}

/** Bagian satu klien dari jatah itu. */
function clientShare(configured) {
  return Math.max(MIN_CLIENT_CALLS, Math.floor(callLimit(configured) / CLIENT_SHARE));
}

/**
 * Ambil satu panggilan dari jatah `service`; false kalau jatah bersama atau bagian `client` habis.
 * `client` null: panggilan milik proxy sendiri (pindah server CoinGecko), cuma dihitung di jatah bersama.
 * `optional`: panggilan halaman Assets. Panggilan itu berhenti lebih awal: sepertiga jatah bersama dan
 * MIN_CLIENT_CALLS terakhir milik tiap klien disisakan untuk pembayaran (kurs + cek likuiditas), jadi
 * melihat-lihat koin tidak membuat pembayaran gagal karena jatahnya habis.
 */
function takeCall(service, configured, client, optional = false) {
  const limit = callLimit(configured);
  const now = Date.now();
  const slot = calls[service];
  if (now - slot.start >= RATE_WINDOW_MS) {
    slot.start = now;
    slot.used = 0;
    slot.byClient.clear();
  }
  if (slot.used >= limit - (optional ? Math.ceil(limit / PAYMENT_RESERVE) : 0)) return false;
  if (client !== null) {
    // byClient cuma berisi klien yang mendapat panggilan, jadi paling banyak `limit` entri.
    const mine = slot.byClient.get(client) ?? 0;
    if (mine >= clientShare(configured) - (optional ? MIN_CLIENT_CALLS : 0)) return false;
    slot.byClient.set(client, mine + 1);
  }
  slot.used += 1;
  return true;
}

/**
 * Batas request per klien per menit. Satu pembayaran swap = 3 request (cek likuiditas, quote, instruksi
 * swap) untuk 2 panggilan Jupiter, ditambah kurs dari tiap HP. Kalau jatah dinaikkan untuk tempat ramai
 * (banyak HP di satu Wi-Fi), batas ini ikut naik supaya bagian jatah klien itu benar-benar bisa terpakai.
 */
function requestLimit(env) {
  const share = Math.max(clientShare(env.JUPITER_CALLS_PER_MIN), clientShare(env.COINGECKO_CALLS_PER_MIN));
  return Math.max(RATE_LIMIT, 2 * share + 10);
}

// Kunci klien -> { start, count }: jumlah request di jendela RATE_WINDOW_MS yang sedang berjalan,
// urut dari jendela yang paling lama dimulai.
const recentByIp = new Map();

/** Kunci klien ini (lihat clientKey), atau null kalau klien sudah melewati `limit` request menit ini. */
function withinRateLimit(request, limit) {
  const key = clientKey(request.headers.get('cf-connecting-ip') || 'unknown');
  const now = Date.now();
  let entry = recentByIp.get(key);
  if (!entry || now - entry.start >= RATE_WINDOW_MS) {
    // Dihapus dulu supaya urutan Map tetap urutan jendela dimulai.
    recentByIp.delete(key);
    if (recentByIp.size >= MAX_TRACKED_IPS) makeRoom(now, limit);
    entry = { start: now, count: 0 };
    recentByIp.set(key, entry);
  }
  entry.count += 1;
  return entry.count <= limit ? key : null;
}

/** Kosongkan sebagian daftar: jendela yang sudah lewat, lalu klien yang sedang tidak diblokir. */
function makeRoom(now, limit) {
  const target = MAX_TRACKED_IPS * 0.9;
  for (const [key, value] of recentByIp) {
    if (now - value.start < RATE_WINDOW_MS) break; // sisanya lebih baru
    recentByIp.delete(key);
  }
  for (const [key, value] of recentByIp) {
    if (recentByIp.size < target) return;
    if (value.count <= limit) recentByIp.delete(key);
  }
  // Semua yang tersisa sedang diblokir: buang yang paling lama.
  for (const key of recentByIp.keys()) {
    if (recentByIp.size < target) return;
    recentByIp.delete(key);
  }
}

/**
 * Kunci batas per IP. Satu pelanggan IPv6 biasanya memegang satu /64 penuh dan bisa berganti alamat
 * di dalamnya, jadi IPv6 dihitung per /64. IPv4 (juga ::ffff:a.b.c.d) per alamat.
 */
function clientKey(ip) {
  if (!ip.includes(':')) return ip;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);
  const [head, tail] = ip.toLowerCase().split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? front : [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back];
  return (
    groups
      .slice(0, 4)
      .map((group) => parseInt(group || '0', 16).toString(16))
      .join(':') + '::/64'
  );
}

function respond({ status, type, body }, cacheControl) {
  return new Response(body, { status, headers: { 'content-type': type, 'cache-control': cacheControl } });
}

function json(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

function error(status, message, headers) {
  return json(status, { error: message }, headers);
}
