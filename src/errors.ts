type ErrorLike = { name?: unknown; code?: unknown; message?: unknown };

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

  // Jaringan & Solana RPC.
  if (/network request failed|failed to fetch|fetch failed|unable to resolve host|UnknownHost|timed? ?out/i.test(msg)) {
    return 'Connection problem. Check your internet and try again.';
  }
  if (/blockhash not found|block height exceeded/i.test(msg)) return 'The transaction expired. Try paying again.';
  if (/insufficient (funds|lamports)|found no record of a prior credit/i.test(msg)) {
    return 'Not enough SOL for network fees. Get devnet SOL from a faucet first.';
  }
  return msg;
}
