import type { PublicKey } from '@solana/web3.js';
import { FEE_WALLET } from './config';
import type { TransferRequest } from './solanaPay';

/**
 * Fee Tapdrop: 1% dari harga, ditanggung merchant (seperti fee kartu atau QRIS). Pembeli tetap membayar tepat
 * harganya; di transaksi yang sama 99% masuk ke merchant dan 1% ke wallet fee Tapdrop (FEE_WALLET).
 * Hanya untuk tagihan Tapdrop: createInvoice menandainya dengan wallet fee sebagai reference kedua. Reference
 * itu bagian standar Solana Pay, jadi wallet lain tetap bisa membayar link-nya (penuh, tanpa fee).
 */
export const FEE_BPS = 100;
export const FEE_LABEL = `Tapdrop fee (${FEE_BPS / 100}%)`;

/**
 * Teks fee buat merchant di Receive sebelum menagih, karena fee-nya dipotong dari uang yang dia terima. null kalau
 * tagihan ke `recipient` (alamat yang diketik) tidak kena fee: build tanpa wallet fee, atau tagihan ke wallet fee itu.
 */
export function feeNotice(recipient: string): string | null {
  if (!FEE_WALLET || recipient.trim() === FEE_WALLET.toBase58()) return null;
  return FEE_LABEL;
}

/**
 * Baris kecil di bawah nominal di Receive: harga lokal (null kalau belum ada) plus fee Tapdrop. Fee-nya ikut di baris
 * ini, bukan baris baru, supaya baris keypad terakhir tetap kelihatan di HP 360x800 dp tanpa scroll.
 */
export function amountCaption(localPrice: string | null, recipient: string): string {
  const fee = feeNotice(recipient);
  if (localPrice) return fee ? `${localPrice} · ${fee}` : localPrice;
  return fee ? `Enter an amount · ${fee}` : 'Enter the amount to charge';
}

/** 1% dari `units` (satuan terkecil USDC), dibulatkan setengah ke atas: 2500000n -> 25000n. */
export function tapdropFee(units: bigint): bigint {
  return (units * BigInt(FEE_BPS) + 5_000n) / 10_000n;
}

/** Penanda fee untuk tagihan baru ke `recipient`: wallet fee, kecuali tagihan yang membayar wallet fee itu sendiri. */
export function feeMarker(recipient: PublicKey): PublicKey[] {
  return FEE_WALLET && !recipient.equals(FEE_WALLET) ? [FEE_WALLET] : [];
}

/**
 * Fee Tapdrop untuk tagihan ini (0n = merchant dibayar penuh): hanya tagihan yang membawa penanda wallet fee
 * HP ini, dan bukan ke atau dari wallet fee itu sendiri. HP merchant dengan wallet fee lain menandai tagihannya
 * dengan wallet yang tidak dikenali di sini, jadi pembeli membayar penuh dan tagihannya tetap lunas.
 */
export function invoiceFee(request: TransferRequest, units: bigint, payer?: PublicKey): bigint {
  const wallet = FEE_WALLET;
  if (!wallet || !request.references.some((r) => r.equals(wallet))) return 0n;
  if (request.recipient.equals(wallet) || payer?.equals(wallet)) return 0n;
  return tapdropFee(units);
}
