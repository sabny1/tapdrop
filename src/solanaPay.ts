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
    throw new Error('This isn’t a Solana Pay link (it must start with "solana:").');
  }
  const body = trimmed.slice('solana:'.length);
  // Dipotong di "?" pertama saja. split('?', 2) membuang semua setelah "?" kedua, jadi link dengan "?"
  // di label atau pesan kehilangan spl-token, amount, atau reference yang ada di belakangnya.
  const [pathRaw, queryRaw] = splitOnce(body, '?');
  const path = decodeURIComponent(pathRaw);

  if (path.startsWith('http')) {
    throw new Error('"Transaction request" links aren’t supported yet, only "transfer request".');
  }

  const req: TransferRequest = {
    recipient: parseKey(path, 'The recipient address in the link is invalid.'),
    references: [],
  };
  for (const pair of queryRaw.split('&')) {
    if (!pair) continue;
    const [k, v] = splitOnce(pair, '='); // "=" di dalam label/pesan ikut jadi isi, tidak memotongnya
    const key = decodeURIComponent(k);
    const value = decodeURIComponent(v.replace(/\+/g, ' '));
    switch (key) {
      case 'amount':
        // "5." diterima sebagai "5": stiker dari Tapdrop versi lama berisi "amount=5.", dan nilainya jelas.
        // Ini lebih longgar dari @solana/pay (yang menolak "5."). ".5", "1e3", dan "-1" tetap ditolak.
        if (!/^\d+(\.\d*)?$/.test(value)) throw new Error('The amount in the link is invalid.');
        req.amount = normalizeAmount(value);
        break;
      case 'spl-token':
        req.splToken = parseKey(value, 'The token address in the link is invalid.');
        break;
      case 'reference':
        req.references.push(parseKey(value, 'A reference in the link is invalid.'));
        break;
      case 'label':
        // "label=" kosong (atau cuma spasi) sama dengan tanpa label: layar dan notifikasi memakai alamatnya.
        if (value.trim()) req.label = value;
        break;
      case 'message':
        // "message=" kosong (atau cuma spasi) sama dengan tanpa note: layar bayar tidak menampilkan kotak ✎ kosong.
        if (value.trim()) req.message = value;
        break;
      case 'memo':
        req.memo = value;
        break;
    }
  }
  return req;
}

/** Pisah di kemunculan pertama `sep`; bagian kedua kosong kalau `sep` tidak ada. */
function splitOnce(text: string, sep: string): [string, string] {
  const i = text.indexOf(sep);
  return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 1)];
}

/** Alamat dari link; kalau rusak, pesan yang bisa dibaca pembeli, bukan "Invalid public key input". */
function parseKey(value: string, message: string): PublicKey {
  try {
    return new PublicKey(value);
  } catch {
    throw new Error(message);
  }
}

/**
 * "5." jadi "5". Keypad menyimpan titik di ujung selagi desimalnya belum diketik, dan stiker lama bisa
 * berisi "amount=5."; link dan toBaseUnits butuh "5".
 */
export function normalizeAmount(amount: string): string {
  return amount.endsWith('.') ? amount.slice(0, -1) : amount;
}

/** "4.5" dengan 6 desimal -> 4500000n, tanpa floating point. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error(`Invalid amount: ${amount}`);
  const [whole, frac = ''] = amount.split('.');
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places.`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

/** Kebalikan toBaseUnits: 2475000n dengan 6 desimal -> "2.475" (tanpa nol di ujung, tanpa floating point). */
export function fromBaseUnits(units: bigint, decimals: number): string {
  if (decimals === 0) return units.toString();
  const digits = units.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
