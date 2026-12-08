import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { FEE_WALLET, USDC_DECIMALS, USDC_MINT } from './config';
import { feeMarker, invoiceFee } from './fee';
import { TransferRequest, encodeTransferRequest, toBaseUnits } from './solanaPay';

/** Isi tagihan: nominal (kosong = pembeli yang mengisi, mis. stiker), nama toko, dan note opsional. */
export type Charge = { amount?: string; label?: string; message?: string };

/**
 * Bikin tagihan baru dengan reference unik (dipakai untuk mencari transaksi pembayarannya). Nama toko dan note
 * (mis. "Coffee Latte") dirapikan, dan yang kosong tidak ditulis ke link. Wallet fee Tapdrop ikut sebagai
 * reference kedua: tanda bagi app Tapdrop pembeli bahwa 1% dari harga dibayarkan ke Tapdrop (lihat fee.ts).
 */
export function createInvoice(recipient: PublicKey, charge: Charge) {
  const reference = Keypair.generate().publicKey;
  const request: TransferRequest = {
    recipient,
    amount: charge.amount || undefined,
    splToken: USDC_MINT,
    references: [reference, ...feeMarker(recipient)],
    label: charge.label?.trim() || undefined,
    message: charge.message?.trim() || undefined,
  };
  return { request, reference, url: encodeTransferRequest(request) };
}

export type PaymentResult = {
  signature: string;
  /** USDC yang benar-benar masuk ke merchant (satuan terkecil). */
  receivedUnits: bigint;
  /** Fee Tapdrop yang dibayarkan di transaksi yang sama, ditanggung merchant; 0n kalau merchant dibayar penuh. */
  feeUnits: bigint;
};

/**
 * Putaran polling yang boleh gagal berturut-turut (RPC sibuk / jaringan putus sebentar) sebelum menunggu
 * dihentikan dengan error. Satu putaran yang kena 429 sudah ~7,5 dtk, karena web3.js mencoba ulang sendiri.
 */
const MAX_FAILED_ROUNDS = 5;
/** Jeda terpanjang antar putaran saat RPC sibuk. Jedanya digandakan tiap putaran gagal supaya batas RPC sempat pulih. */
const MAX_INTERVAL_MS = 15_000;

/**
 * Polling sampai ada transaksi yang memuat `reference`, lalu pastikan USDC yang benar-benar masuk ke merchant
 * cukup: harga penuh, atau (tagihan Tapdrop) harga dikurangi fee Tapdrop, asalkan wallet fee menerima fee itu di
 * transaksi yang sama. Return null kalau dibatalkan.
 */
export async function waitForPayment(
  connection: Connection,
  request: TransferRequest,
  reference: PublicKey,
  isCancelled: () => boolean,
  intervalMs = 1500,
): Promise<PaymentResult | null> {
  const expected = request.amount ? toBaseUnits(request.amount, USDC_DECIMALS) : 0n;
  // Fee yang boleh dipotong app Tapdrop pembeli (0n untuk tagihan tanpa penanda wallet fee HP ini).
  const fee = invoiceFee(request, expected);
  const recipient = request.recipient.toBase58();
  const feeOwner = FEE_WALLET?.toBase58();
  const usdc = USDC_MINT.toBase58();

  let failedRounds = 0;
  while (!isCancelled()) {
    try {
      const sigs = await connection.getSignaturesForAddress(reference, { limit: 5 }, 'confirmed');
      for (const s of sigs) {
        if (s.err) continue;
        // Versi 1 juga dibaca: pembayaran pembeli dari wallet yang memakai transaksi v1 ditolak RPC kalau batasnya 0.
        const tx = await connection.getParsedTransaction(s.signature, {
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 1,
        });
        const meta = tx?.meta;
        if (!meta) continue;

        // Perubahan saldo USDC milik wallet `owner` di transaksi ini: jumlah semua akun USDC-nya, bukan akun pertama
        // saja. Akun USDC lain miliknya yang ditutup di transaksi yang sama cuma ada di saldo sebelum; kalau yang
        // dibaca akun pertama, akun kosong itu terpasang dengan ATA-nya dan saldo lama terbaca sebagai uang masuk.
        const delta = (owner: string) => {
          const units = (list: typeof meta.postTokenBalances) =>
            (list ?? []).reduce(
              (total, b) => (b.owner === owner && b.mint === usdc ? total + BigInt(b.uiTokenAmount.amount) : total),
              0n,
            );
          return units(meta.postTokenBalances) - units(meta.preTokenBalances);
        };
        const received = delta(recipient);

        if (received > 0n && received >= expected) {
          return { signature: s.signature, receivedUnits: received, feeUnits: 0n };
        }
        // Dibayar app Tapdrop: 1% dari harga masuk ke wallet fee di transaksi yang sama, sisanya ke merchant.
        if (fee > 0n && feeOwner && received > 0n && received >= expected - fee && delta(feeOwner) >= fee) {
          return { signature: s.signature, receivedUnits: received, feeUnits: fee };
        }
      }
      failedRounds = 0;
    } catch (e) {
      // RPC publik membalas 429 (mis. tab History di HP / IP yang sama baru membaca banyak transaksi) atau jaringan
      // putus sebentar: tagihannya tetap ditunggu, dan transaksi yang sudah masuk dibaca lagi di putaran berikutnya.
      if (isCancelled()) return null;
      if (++failedRounds >= MAX_FAILED_ROUNDS) throw e;
    }
    const delay = failedRounds ? Math.min(intervalMs * 2 ** failedRounds, MAX_INTERVAL_MS) : intervalMs;
    await new Promise((r) => setTimeout(r, delay));
  }
  return null;
}
