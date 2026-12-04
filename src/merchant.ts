import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { USDC_DECIMALS, USDC_MINT } from './config';
import { TransferRequest, encodeTransferRequest, toBaseUnits } from './solanaPay';

/** Bikin tagihan baru dengan reference unik (dipakai untuk mencari transaksi pembayarannya). */
export function createInvoice(recipient: PublicKey, amount: string | undefined, label: string) {
  const reference = Keypair.generate().publicKey;
  const request: TransferRequest = {
    recipient,
    amount: amount || undefined,
    splToken: USDC_MINT,
    references: [reference],
    label: label || undefined,
  };
  return { request, reference, url: encodeTransferRequest(request) };
}

export type PaymentResult = { signature: string; receivedUnits: bigint };

/**
 * Polling sampai ada transaksi yang memuat `reference`, lalu pastikan USDC yang
 * benar-benar masuk ke merchant cukup. Return null kalau dibatalkan.
 */
export async function waitForPayment(
  connection: Connection,
  request: TransferRequest,
  reference: PublicKey,
  isCancelled: () => boolean,
  intervalMs = 1500,
): Promise<PaymentResult | null> {
  const expected = request.amount ? toBaseUnits(request.amount, USDC_DECIMALS) : 0n;
  const recipient = request.recipient.toBase58();
  const usdc = USDC_MINT.toBase58();

  while (!isCancelled()) {
    const sigs = await connection.getSignaturesForAddress(reference, { limit: 5 }, 'confirmed');
    for (const s of sigs) {
      if (s.err) continue;
      const tx = await connection.getParsedTransaction(s.signature, {
        commitment: 'confirmed',
        maxSupportedTransactionVersion: 0,
      });
      if (!tx?.meta) continue;

      const balanceOf = (list: typeof tx.meta.postTokenBalances) =>
        BigInt(
          list?.find((b) => b.owner === recipient && b.mint === usdc)?.uiTokenAmount.amount ?? '0',
        );
      const received = balanceOf(tx.meta.postTokenBalances) - balanceOf(tx.meta.preTokenBalances);

      if (received > 0n && received >= expected) {
        return { signature: s.signature, receivedUnits: received };
      }
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return null;
}
