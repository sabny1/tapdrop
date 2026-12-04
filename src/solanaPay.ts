import { PublicKey } from '@solana/web3.js';

/**
 * Solana Pay "transfer request":
 *   solana:<recipient>?amount=<desimal>&spl-token=<mint>&reference=<pubkey>&label=..&message=..
 * Spesifikasi: https://docs.solanapay.com/spec
 *
 * Ditulis sendiri (bukan @solana/pay) karena @solana/pay versi terbaru dibangun di atas
 * @solana/kit, sedangkan Mobile Wallet Adapter masih memakai @solana/web3.js v1.
 */
export type TransferRequest = {
  recipient: PublicKey;
  /** Nominal dalam bentuk desimal string, mis. "4.50". Kosong = pembeli isi sendiri. */
  amount?: string;
  splToken?: PublicKey;
  references: PublicKey[];
  label?: string;
  message?: string;
  memo?: string;
};

export function encodeTransferRequest(req: TransferRequest): string {
  const params: string[] = [];
  const add = (k: string, v: string) =>
    params.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);

  if (req.amount) add('amount', req.amount);
  if (req.splToken) add('spl-token', req.splToken.toBase58());
  for (const ref of req.references) add('reference', ref.toBase58());
  if (req.label) add('label', req.label);
  if (req.message) add('message', req.message);
  if (req.memo) add('memo', req.memo);

  const query = params.length ? `?${params.join('&')}` : '';
  return `solana:${req.recipient.toBase58()}${query}`;
}

export function parseTransferRequest(url: string): TransferRequest {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith('solana:')) {
    throw new Error('Ini bukan link Solana Pay (harus diawali "solana:").');
  }
  const body = trimmed.slice('solana:'.length);
  const [pathRaw, queryRaw = ''] = body.split('?', 2);
  const path = decodeURIComponent(pathRaw);

  if (path.startsWith('http')) {
    throw new Error('Link "transaction request" belum didukung, baru "transfer request".');
  }

  let recipient: PublicKey;
  try {
    recipient = new PublicKey(path);
  } catch {
    throw new Error('Alamat penerima di link tidak valid.');
  }

  const req: TransferRequest = { recipient, references: [] };
  for (const pair of queryRaw.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=', 2);
    const key = decodeURIComponent(k);
    const value = decodeURIComponent(v.replace(/\+/g, ' '));
    switch (key) {
      case 'amount':
        if (!/^\d+(\.\d+)?$/.test(value)) throw new Error('Nominal di link tidak valid.');
        req.amount = value;
        break;
      case 'spl-token':
        req.splToken = new PublicKey(value);
        break;
      case 'reference':
        req.references.push(new PublicKey(value));
        break;
      case 'label':
        req.label = value;
        break;
      case 'message':
        req.message = value;
        break;
      case 'memo':
        req.memo = value;
        break;
    }
  }
  return req;
}

/** "4.5" dengan 6 desimal -> 4500000n, tanpa floating point. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error(`Nominal tidak valid: ${amount}`);
  const [whole, frac = ''] = amount.split('.');
  if (frac.length > decimals) throw new Error(`Maksimal ${decimals} angka di belakang koma.`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}
