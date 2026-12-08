import {
  PublicKey,
  type Connection,
  type ParsedInstruction,
  type ParsedTransactionWithMeta,
  type PartiallyDecodedInstruction,
} from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { skipToken, useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { CLUSTER, FEE_WALLET, USDC_DECIMALS, USDC_MINT } from './config';
import { tapdropFee as tapdropFeeOf } from './fee';
import { useConnection } from './session';
import { fromBaseUnits } from './solanaPay';

/**
 * Riwayat pembayaran tab History: transaksi yang menyentuh akun USDC wallet, dibaca dari blockchain
 * (cluster aktif). Semua pembayaran Tapdrop lewat akun itu, masuk maupun keluar, termasuk yang dibayar
 * pakai token lain di mainnet (hasil swap masuk dulu ke akun USDC pembayar).
 */

/** Satu baris riwayat: USDC yang masuk ke atau keluar dari wallet dalam satu transaksi. */
export type HistoryEntry = {
  signature: string;
  /** Waktu blok (ms); null kalau RPC tidak tahu. */
  time: number | null;
  direction: 'in' | 'out';
  /** Jumlah USDC (desimal, selalu positif), mis. "2.5"; null = transaksi gagal yang nominalnya tidak terbaca. */
  amount: string | null;
  /** Wallet di sisi lain (pengirim atau penerima); null kalau tidak diketahui. */
  counterparty: string | null;
  /** Transaksi masuk ke jaringan tapi gagal: tidak ada USDC yang berpindah, wallet ini cuma membayar biaya. */
  failed: boolean;
  /** Biaya jaringan (lamports) kalau wallet ini yang membayarnya; selain itu null. */
  fee: number | null;
  /**
   * Fee Tapdrop (USDC desimal) yang masuk ke wallet fee di transaksi ini, mis. "0.025"; null kalau tidak ada.
   * Sudah termasuk di `amount` pembayaran keluar, dan sudah dipotong dari `amount` pembayaran masuk.
   */
  tapdropFee: string | null;
};

type Instruction = ParsedInstruction | PartiallyDecodedInstruction;

/** USDC berpindah dari akun token `from` (kosong untuk mint) ke `to`. */
type Move = { from: string; to: string; units: bigint; authority: string | null };

/** Akun USDC (ATA) milik wallet. Wallet PDA juga punya ATA, jadi alamat di luar kurva diizinkan. */
export function usdcAccount(owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(USDC_MINT, owner, true);
}

const units = (v: unknown): bigint | null => (typeof v === 'string' && /^\d+$/.test(v) ? BigInt(v) : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Instruksi yang diurai RPC (jsonParsed) dari program `program`, atau null. */
function parsed(ix: Instruction, program: string): { type: string; info: Record<string, unknown> } | null {
  if (!('parsed' in ix) || ix.program !== program) return null;
  const { type, info } = (ix.parsed ?? {}) as { type?: unknown; info?: unknown };
  return typeof type === 'string' && info && typeof info === 'object' ? { type, info: info as Record<string, unknown> } : null;
}

/** Perpindahan USDC dari instruksi token: transfer, transferChecked, mintTo, mintToChecked. */
function moves(instructions: Instruction[], usdc: string): Move[] {
  const out: Move[] = [];
  for (const ix of instructions) {
    const p = parsed(ix, 'spl-token');
    if (!p) continue;
    const { type, info } = p;
    // Varian "Checked" menyebut mint-nya; varian biasa tidak, dan dihitung hanya kalau menyentuh akun USDC
    // wallet ini (dicek pemanggil).
    if ((type === 'transferChecked' || type === 'mintToChecked') && info.mint !== usdc) continue;
    if (type === 'mintTo' && info.mint !== usdc) continue;
    const amount = units(info.amount) ?? units((info.tokenAmount as { amount?: unknown } | undefined)?.amount);
    if (amount === null) continue;
    if (type === 'transfer' || type === 'transferChecked') {
      const from = text(info.source);
      const to = text(info.destination);
      if (from && to) out.push({ from, to, units: amount, authority: text(info.authority) ?? text(info.multisigAuthority) });
    } else if (type === 'mintTo' || type === 'mintToChecked') {
      const to = text(info.account);
      if (to) out.push({ from: '', to, units: amount, authority: null });
    }
  }
  return out;
}

function largest(list: Move[]): Move {
  return list.reduce((a, b) => (b.units > a.units ? b : a));
}

const sum = (list: Move[]) => list.reduce((total, m) => total + m.units, 0n);

/**
 * Ringkas satu transaksi jadi baris riwayat untuk wallet `owner`, atau null kalau tidak ada USDC wallet ini
 * yang berpindah (mis. cuma membuat akun) atau transaksinya gagal dan biayanya dibayar orang lain.
 */
export function summarizeTransaction(tx: ParsedTransactionWithMeta, owner: string): HistoryEntry | null {
  const meta = tx.meta;
  if (!meta) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const feePayer = keys[0];
  const failed = meta.err != null;
  // Percobaan orang lain yang gagal: tidak ada yang berpindah dan wallet ini tidak membayar apa-apa.
  if (failed && feePayer !== owner) return null;

  const usdc = USDC_MINT.toBase58();
  const topLevel = tx.transaction.message.instructions as Instruction[];
  const inner = (meta.innerInstructions ?? []).flatMap((group) => group.instructions as Instruction[]);

  // Pemilik setiap akun token: dari saldo token yang dicatat RPC, lalu dari instruksi pembuatan ATA (akun yang
  // dibuat di transaksi gagal tidak punya catatan saldo).
  const ownerOf = new Map<string, string>();
  const mine = new Set<string>([usdcAccount(new PublicKey(owner)).toBase58()]);
  const change = new Map<string, bigint>(); // perubahan saldo USDC per wallet
  const balances = [
    ...(meta.preTokenBalances ?? []).map((b) => ({ b, sign: -1n })),
    ...(meta.postTokenBalances ?? []).map((b) => ({ b, sign: 1n })),
  ];
  for (const { b, sign } of balances) {
    const account = keys[b.accountIndex];
    if (!account || !b.owner) continue;
    ownerOf.set(account, b.owner);
    if (b.mint !== usdc) continue;
    if (b.owner === owner) mine.add(account);
    const amount = units(b.uiTokenAmount.amount);
    if (amount !== null) change.set(b.owner, (change.get(b.owner) ?? 0n) + sign * amount);
  }
  for (const ix of [...topLevel, ...inner]) {
    const p = parsed(ix, 'spl-associated-token-account');
    if (!p || (p.type !== 'create' && p.type !== 'createIdempotent')) continue;
    const account = text(p.info.account);
    const wallet = text(p.info.wallet);
    if (account && wallet && !ownerOf.has(account)) ownerOf.set(account, wallet);
  }
  const notMe = (wallet: string | null | undefined) => (wallet && wallet !== owner ? wallet : null);

  // Transaksi gagal: saldo tidak berubah dan inner instruction tidak lengkap, jadi yang dibaca hanya instruksi
  // utamanya (pembayaran Tapdrop selalu instruksi utama). Perpindahan di dalam program (inner) hanya dipercaya
  // kalau instruksi utama memindahkan USDC wallet ini (pembayaran Tapdrop, kirim dari wallet, faucet). Swap
  // multi-hop bisa melewatkan USDC lewat akun USDC wallet sebagai perantara (masuk lalu keluar lagi, saldonya
  // tetap). Itu bukan pembayaran, jadi selain kasus tadi dipakai selisih saldo di bawah.
  const mainMoves = moves(topLevel, usdc);
  const viaMain = mainMoves.some((m) => mine.has(m.from) || mine.has(m.to));
  const all = failed ? mainMoves : viaMain ? [...mainMoves, ...moves(inner, usdc)] : [];
  const outs = all.filter((m) => mine.has(m.from) && !mine.has(m.to));
  const ins = all.filter((m) => !mine.has(m.from) && mine.has(m.to));

  let direction: HistoryEntry['direction'];
  let amount: bigint | null;
  let counterparty: string | null;
  if (outs.length > 0) {
    // Ada USDC yang keluar ke wallet lain: ini pembayaran, walau USDC-nya baru masuk dari swap di transaksi
    // yang sama (selisih saldonya nyaris nol).
    const top = largest(outs);
    direction = 'out';
    amount = sum(outs);
    counterparty = notMe(ownerOf.get(top.to));
  } else if (ins.length > 0) {
    const top = largest(ins);
    direction = 'in';
    amount = sum(ins);
    // USDC yang dicetak (mis. faucet) tidak punya akun asal: pengirimnya yang membayar transaksi.
    counterparty = top.from ? notMe(ownerOf.get(top.from) ?? top.authority) : notMe(feePayer);
  } else if (!failed && (change.get(owner) ?? 0n) !== 0n) {
    // USDC yang hanya dipindahkan program, atau instruksi yang tidak bisa diurai RPC: pakai perubahan saldo,
    // lawannya wallet yang berubah paling banyak ke arah sebaliknya.
    const mineChange = change.get(owner) ?? 0n;
    direction = mineChange > 0n ? 'in' : 'out';
    amount = mineChange > 0n ? mineChange : -mineChange;
    let best: [string, bigint] | null = null;
    for (const [wallet, delta] of change) {
      if (wallet === owner) continue;
      const opposite = mineChange > 0n ? -delta : delta;
      if (opposite > 0n && (!best || opposite > best[1])) best = [wallet, opposite];
    }
    // Tanpa lawan (mis. USDC dicetak program faucet): pengirimnya yang membayar transaksi, seperti mint biasa.
    counterparty = best ? best[0] : mineChange > 0n ? notMe(feePayer) : null;
  } else if (failed) {
    direction = 'out';
    amount = null;
    counterparty = null;
  } else {
    return null;
  }

  // Fee Tapdrop: kenaikan saldo USDC wallet fee di transaksi ini (lihat fee.ts), dari saldo supaya tetap terbaca
  // apa pun instruksinya, asal jumlahnya tepat 1% dari harga pembayaran ini. Bayar langsung ke wallet fee (tagihan
  // tanpa fee) atau USDC lain yang ikut dikirim ke sana bukan fee. Bagi wallet fee sendiri fee itu uang masuk biasa.
  const feeOwner = FEE_WALLET?.toBase58();
  const feeIn = !failed && amount !== null && feeOwner && feeOwner !== owner ? (change.get(feeOwner) ?? 0n) : 0n;
  // Harga yang ditagih: pembayaran keluar sudah termasuk fee-nya, pembayaran masuk sudah dipotong fee.
  const price = amount === null ? 0n : direction === 'out' ? amount : amount + feeIn;
  const tapdropFee = feeIn > 0n && feeIn === tapdropFeeOf(price) ? feeIn : 0n;

  return {
    signature: tx.transaction.signatures[0],
    time: tx.blockTime ? tx.blockTime * 1000 : null,
    direction,
    amount: amount === null ? null : fromBaseUnits(amount, USDC_DECIMALS),
    counterparty,
    failed,
    fee: feePayer === owner ? meta.fee : null,
    tapdropFee: tapdropFee > 0n ? fromBaseUnits(tapdropFee, USDC_DECIMALS) : null,
  };
}

/* ---------- Mengambil riwayat dari RPC ---------- */

/**
 * Transaksi per halaman (per "Load more"). RPC devnet publik cuma melayani sekitar 10 getTransaction
 * sekaligus; sesudah itu membalas 429 dan pulihnya lambat (diukur 2026-12-08: 10 lancar, 20 gagal).
 */
export const HISTORY_PAGE_SIZE = 10;
/** Paling banyak sekian getParsedTransaction sekaligus, supaya permintaannya tidak menumpuk di RPC publik. */
const PARALLEL = 2;
/** Ringkasan yang diingat (per endpoint, wallet, dan signature), cukup untuk puluhan halaman. */
const CACHE_LIMIT = 1000;

export type HistoryPage = {
  entries: HistoryEntry[];
  /** Signature terakhir halaman ini, untuk halaman berikutnya; null kalau riwayatnya sudah habis. */
  next: string | null;
};

/**
 * Ringkasan transaksi yang sudah dibaca. Transaksi yang sudah terkonfirmasi tidak berubah lagi, jadi tarik ke
 * bawah cukup meminta daftar signature-nya saja. null = transaksi yang tidak relevan untuk wallet itu.
 */
const summaries = new Map<string, HistoryEntry | null>();

/**
 * Jalankan `fn` untuk setiap item, paling banyak `limit` sekaligus; urutan hasil sama dengan urutan item.
 * Begitu satu gagal, atau `signal` dibatalkan (React Query: refresh baru, ganti wallet), item berikutnya tidak
 * dimulai lagi. RPC publik yang sudah membalas 429 tidak terus dibebani, dan muatan yang dibatalkan tidak jalan
 * bersamaan dengan penggantinya. Yang sudah terlanjur jalan dibiarkan selesai (web3.js tidak bisa membatalkannya).
 */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      if (signal?.aborted) throw new Error('Loading the payment history was cancelled.');
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Ringkasan satu transaksi untuk `owner`. undefined = RPC belum punya transaksinya (baru saja terkonfirmasi):
 * tidak diingat, jadi diminta lagi lain kali. `blockTime` (detik) dari daftar signature, kalau transaksinya
 * sendiri tidak membawa waktu.
 */
async function summary(
  connection: Connection,
  owner: string,
  signature: string,
  blockTime?: number | null,
): Promise<HistoryEntry | null | undefined> {
  const key = `${connection.rpcEndpoint}|${owner}|${signature}`;
  const known = summaries.get(key);
  if (known !== undefined) return known;
  // Versi 1 (SIMD-0385) sudah dipakai di jaringan. Dengan batas 0, RPC menolak satu transaksi v1 di akun USDC
  // ini (kode -32015), dan seluruh halaman riwayatnya ikut gagal setiap kali dibaca.
  const tx = await connection.getParsedTransaction(signature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 1,
  });
  if (!tx) return undefined;
  const entry = summarizeTransaction(tx, owner);
  if (entry && entry.time === null && blockTime) entry.time = blockTime * 1000;
  summaries.set(key, entry);
  // Map menyimpan urutan masuk: yang paling lama dibuang dulu.
  if (summaries.size > CACHE_LIMIT) summaries.delete(summaries.keys().next().value as string);
  return entry;
}

/**
 * Satu halaman riwayat wallet `owner`, terbaru dulu, sebelum signature `before` (kosong = dari yang terbaru).
 * Satu transaksi yang gagal dimuat menggagalkan seluruh halaman: daftar yang diam-diam kurang satu pembayaran
 * lebih buruk daripada pesan error.
 */
export async function fetchHistoryPage(
  connection: Connection,
  owner: PublicKey,
  before?: string,
  signal?: AbortSignal,
): Promise<HistoryPage> {
  const wallet = owner.toBase58();
  const signatures = await connection.getSignaturesForAddress(
    usdcAccount(owner),
    { before, limit: HISTORY_PAGE_SIZE },
    'confirmed',
  );
  const entries = await mapLimit(
    signatures,
    PARALLEL,
    (s) => summary(connection, wallet, s.signature, s.blockTime),
    signal,
  );
  return {
    entries: entries.filter((e): e is HistoryEntry => !!e),
    next: signatures.length === HISTORY_PAGE_SIZE ? signatures[signatures.length - 1].signature : null,
  };
}

/** Satu transaksi riwayat (halaman struk yang dibuka langsung), atau null kalau tidak ada / tidak relevan. */
export async function fetchHistoryEntry(
  connection: Connection,
  owner: PublicKey,
  signature: string,
): Promise<HistoryEntry | null> {
  return (await summary(connection, owner.toBase58(), signature)) ?? null;
}

/** Cari transaksi di halaman-halaman riwayat yang sudah dimuat. */
export function findHistoryEntry(
  data: InfiniteData<HistoryPage> | undefined,
  signature: string,
): HistoryEntry | undefined {
  for (const page of data?.pages ?? []) {
    const entry = page.entries.find((e) => e.signature === signature);
    if (entry) return entry;
  }
  return undefined;
}

/**
 * Halaman transaksi di Solana Explorer, di cluster yang dipakai app. Signature bisa datang dari deep link
 * (halaman struk), jadi di-encode: ?, & dan # di dalamnya tidak bisa mengubah setelan Explorer (mis. RPC lain).
 */
export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}${CLUSTER === 'devnet' ? '?cluster=devnet' : ''}`;
}

/** Key React Query riwayat satu wallet. Invalidasi ['history'] (setelah pembayaran) mengenai semuanya. */
export function historyKey(endpoint: string, owner: string | null) {
  return ['history', endpoint, owner] as const;
}

/** Riwayat wallet `owner` per halaman (Load more); tidak memuat apa pun selama `owner` null. */
export function useHistory(owner: PublicKey | null) {
  const connection = useConnection();
  return useInfiniteQuery({
    queryKey: historyKey(connection.rpcEndpoint, owner?.toBase58() ?? null),
    // signal dibaca: muatan yang dibatalkan React Query (refresh baru, ganti wallet) berhenti membaca RPC.
    queryFn: owner
      ? ({ pageParam, signal }: { pageParam: string | undefined; signal: AbortSignal }) =>
          fetchHistoryPage(connection, owner, pageParam, signal)
      : skipToken,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page: HistoryPage) => page.next ?? undefined,
  });
}

/**
 * Satu transaksi untuk halaman struk: diambil dari daftar riwayat yang sudah dimuat, atau dari RPC kalau
 * halamannya dibuka langsung. Transaksi yang terkonfirmasi tidak berubah, jadi tidak pernah dianggap basi.
 */
export function useHistoryEntry(owner: PublicKey | null, signature: string) {
  const connection = useConnection();
  const client = useQueryClient();
  const wallet = owner?.toBase58() ?? null;
  return useQuery({
    queryKey: ['history-entry', connection.rpcEndpoint, wallet, signature],
    queryFn: owner ? () => fetchHistoryEntry(connection, owner, signature) : skipToken,
    initialData: () =>
      wallet
        ? findHistoryEntry(
            client.getQueryData<InfiniteData<HistoryPage>>(historyKey(connection.rpcEndpoint, wallet)),
            signature,
          )
        : undefined,
    staleTime: Infinity,
  });
}
