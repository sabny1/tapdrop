import { NO_SOL_FOR_FEES } from './networkText';

type ErrorLike = { name?: unknown; code?: unknown; message?: unknown; status?: unknown };

/** Error dari API HTTP (CoinGecko, Jupiter, proxy Tapdrop) yang membawa status HTTP-nya. */
export function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

/**
 * Pembayaran swap gagal, lalu quote barunya juga gagal dimuat. Pesan pembayarannya tetap di depan (pembeli harus tahu
 * percobaan tadi gagal), disusul cara memuat harga baru. Error quote-nya sendiri muncul waktu token itu ditekan lagi.
 */
export function requoteFailedMessage(payError: string, symbol: string): string {
  return `${payError}\nTap ${symbol} again to get a new price.`;
}

/**
 * Ubah error teknis (wallet, jaringan, Solana) jadi pesan singkat berbahasa Inggris.
 * Pesan buatan app sendiri sudah berbahasa Inggris, jadi diteruskan apa adanya.
 */
export function friendlyError(e: unknown): string {
  if (__DEV__) console.log('[Tapdrop] error:', e);
  const err = (typeof e === 'object' && e !== null ? e : {}) as ErrorLike;
  const msg = typeof err.message === 'string' && err.message ? err.message : String(e);

  // Mobile Wallet Adapter: kode string dari native module...
  switch (err.code) {
    case 'ERROR_WALLET_NOT_FOUND':
      return 'No Solana wallet on this phone. Install Phantom or Solflare first.';
    case 'ERROR_ASSOCIATION_CANCELLED':
      return 'The wallet was closed before finishing. Try again.';
    case 'ERROR_SESSION_CLOSED':
    case 'ERROR_SESSION_TIMEOUT':
      return 'Lost connection to the wallet. Try again.';
  }
  // ...dan kode angka dari protokol (jawaban wallet).
  if (err.name === 'SolanaMobileWalletAdapterProtocolError') {
    if (err.code === -1) return 'Wallet access was denied.';
    if (err.code === -3) return 'Transaction rejected in the wallet.';
    if (err.code === -4) return 'The wallet couldn’t send the transaction. Try again.';
  }
  if (/association cancelled|cancelled by user|CancellationException/i.test(msg)) {
    return 'The wallet was closed before finishing. Try again.';
  }
  // Wallet terbuka tapi tidak menjawab permintaan dalam batas waktu (90 detik).
  if (err.name === 'SolanaMobileWalletAdapterError' && /timed? ?out|timeout/i.test(msg)) {
    return 'The wallet didn’t respond. Try paying again.';
  }
  if (/no installed wallet/i.test(msg)) return 'No Solana wallet on this phone. Install Phantom or Solflare first.';

  // CoinGecko/Jupiter (atau proxy Tapdrop) sedang membatasi permintaan; begitu juga RPC Solana, yang error
  // 429-nya dari web3.js tidak membawa status (pesannya "429 Too Many Requests: {json}" atau kode JSON-RPC 429).
  if (err.status === 429 || err.code === 429 || /^429 |too many requests/i.test(msg)) {
    return 'Too many requests right now. Wait a minute and try again.';
  }
  // Proxy atau layanan di belakangnya sedang gagal / tidak bisa dihubungi (502, 503, 504, ...).
  if (typeof err.status === 'number' && err.status >= 500) {
    return 'Prices and swaps are briefly unavailable. Try again in a moment.';
  }
  // Proxy menolak app (401/403: key atau header bermasalah) atau alamatnya salah (404).
  if (err.status === 401 || err.status === 403 || err.status === 404) {
    return 'Tapdrop’s price service isn’t set up correctly. Try again later.';
  }

  // Jaringan & Solana RPC.
  if (/network request failed|failed to fetch|fetch failed|unable to resolve host|UnknownHost|timed? ?out/i.test(msg)) {
    return 'Connection problem. Check your internet and try again.';
  }
  if (/blockhash not found|block height exceeded/i.test(msg)) return 'The transaction expired. Try paying again.';
  if (/insufficient (funds|lamports)|found no record of a prior credit/i.test(msg)) {
    return NO_SOL_FOR_FEES;
  }
  return msg;
}
