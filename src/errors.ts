type ErrorLike = { name?: unknown; code?: unknown; message?: unknown };

/**
 * Ubah error teknis (wallet, jaringan, Solana) jadi pesan singkat berbahasa Indonesia.
 * Pesan buatan app sendiri sudah berbahasa Indonesia, jadi diteruskan apa adanya.
 */
export function friendlyError(e: unknown): string {
  if (__DEV__) console.log('[TapPay] error:', e);
  const err = (typeof e === 'object' && e !== null ? e : {}) as ErrorLike;
  const msg = typeof err.message === 'string' && err.message ? err.message : String(e);

  // Mobile Wallet Adapter: kode string dari native module...
  switch (err.code) {
    case 'ERROR_WALLET_NOT_FOUND':
      return 'Belum ada wallet Solana di HP ini. Install Phantom atau Solflare dulu.';
    case 'ERROR_ASSOCIATION_CANCELLED':
      return 'Wallet ditutup sebelum tersambung. Coba lagi.';
    case 'ERROR_SESSION_CLOSED':
    case 'ERROR_SESSION_TIMEOUT':
      return 'Koneksi ke wallet terputus. Coba lagi.';
  }
  // ...dan kode angka dari protokol (jawaban wallet).
  if (err.name === 'SolanaMobileWalletAdapterProtocolError') {
    if (err.code === -1) return 'Akses wallet ditolak.';
    if (err.code === -3) return 'Transaksi ditolak di wallet.';
    if (err.code === -4) return 'Wallet gagal mengirim transaksi. Coba lagi.';
  }
  if (/association cancelled|cancelled by user/i.test(msg)) return 'Wallet ditutup sebelum tersambung. Coba lagi.';
  if (/no installed wallet/i.test(msg)) return 'Belum ada wallet Solana di HP ini. Install Phantom atau Solflare dulu.';

  // Jaringan & Solana RPC.
  if (/network request failed|failed to fetch|timed? ?out/i.test(msg)) return 'Koneksi internet bermasalah. Coba lagi.';
  if (/blockhash not found|block height exceeded/i.test(msg)) return 'Transaksi kedaluwarsa. Coba bayar lagi.';
  if (/insufficient (funds|lamports)|found no record of a prior credit/i.test(msg)) {
    return 'SOL untuk biaya jaringan tidak cukup. Isi SOL devnet dulu dari faucet.';
  }
  return msg;
}
