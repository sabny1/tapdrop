import {
  AddressLookupTableAccount,
  BlockheightBasedTransactionConfirmationStrategy,
  ComputeBudgetProgram,
  Connection,
  LAMPORTS_PER_SOL,
  PACKET_DATA_SIZE,
  PublicKey,
  TransactionExpiredBlockheightExceededError,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type TransactionError,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  CLUSTER,
  FEE_WALLET,
  KNOWN_SYMBOLS,
  MAX_PRICE_IMPACT,
  SWAP_ENABLED,
  USDC_DECIMALS,
  USDC_MINT,
  WSOL_MINT,
  symbolFor,
} from './config';
import { checkTokenLiquidity } from './coingecko';
import { invoiceFee } from './fee';
import { JupiterQuote, getSwapInstructions, quoteExactOut } from './jupiter';
import { TransferRequest, toBaseUnits } from './solanaPay';

export type WalletToken = {
  mint: string;
  symbol: string;
  decimals: number;
  uiAmount: number;
};

/** SOL + semua token SPL yang saldonya > 0. */
export async function getWalletTokens(
  connection: Connection,
  owner: PublicKey,
): Promise<WalletToken[]> {
  const [lamports, parsed] = await Promise.all([
    connection.getBalance(owner),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
  ]);

  const tokens: WalletToken[] = [];
  if (lamports > 0) {
    tokens.push({
      mint: WSOL_MINT.toBase58(),
      symbol: 'SOL',
      decimals: 9,
      uiAmount: lamports / LAMPORTS_PER_SOL,
    });
  }
  for (const { account } of parsed.value) {
    const info = account.data.parsed.info;
    const ui = Number(info.tokenAmount.uiAmountString);
    if (ui > 0) {
      tokens.push({
        mint: info.mint,
        symbol: symbolFor(info.mint),
        decimals: info.tokenAmount.decimals,
        uiAmount: ui,
      });
    }
  }
  // USDC paling atas, karena paling murah (tanpa swap).
  return tokens.sort((a, b) =>
    a.mint === USDC_MINT.toBase58() ? -1 : b.mint === USDC_MINT.toBase58() ? 1 : 0,
  );
}

export type PaymentPlan = {
  request: TransferRequest;
  amount: string; // USDC, desimal
  /** Harga penuh yang dibayar pembeli (satuan terkecil USDC). */
  usdcUnits: bigint;
  /** Fee Tapdrop yang diambil dari harga itu, ditanggung merchant (lihat fee.ts); 0n = merchant menerima penuh. */
  feeUnits: bigint;
  payWith: WalletToken;
  /** Perkiraan maksimal token yang terpakai (sudah termasuk slippage). */
  maxInputUi: number;
  quote?: JupiterQuote;
  priceImpact?: number;
};

// "Merchant", bukan "sticker": link yang sama juga bisa ditempel di beranda, bukan cuma dibaca dari stiker.
const ONLY_USDC = 'Tapdrop can only pay merchants in USDC.';

/**
 * Tapdrop hanya membayar tagihan USDC di jaringan yang sedang dipakai, dengan nominal yang sah untuk
 * USDC. Dicek begitu link dibaca: link lain ditolak di beranda dengan kalimat yang menyebut apa yang
 * diminta, bukan tampil sebagai tagihan USDC lalu baru gagal setelah token dipilih.
 */
export function assertPayableRequest(request: TransferRequest): void {
  const mint = request.splToken?.toBase58();
  if (mint !== USDC_MINT.toBase58()) {
    const asked = request.amount ? `${request.amount} ` : '';
    // Tanpa spl-token, link Solana Pay meminta SOL native.
    if (!mint) throw new Error(`This merchant asks for ${asked}SOL. ${ONLY_USDC}`);
    const symbol = KNOWN_SYMBOLS[mint];
    if (symbol === 'USDC') {
      // Mint USDC milik jaringan lain (mainnet vs devnet): token-nya benar, jaringannya salah.
      const other = CLUSTER === 'mainnet' ? 'devnet' : 'mainnet';
      throw new Error(`This merchant asks for ${other} USDC, but Tapdrop is running on ${CLUSTER}.`);
    }
    if (symbol) throw new Error(`This merchant asks for ${asked}${symbol}. ${ONLY_USDC}`);
    throw new Error(`This merchant asks for an unsupported token (${symbolFor(mint)}). ${ONLY_USDC}`);
  }
  if (request.amount !== undefined) {
    const decimals = request.amount.split('.')[1]?.length ?? 0;
    if (decimals > USDC_DECIMALS) {
      throw new Error(`The amount in the link has more than ${USDC_DECIMALS} decimal places, which USDC can’t pay.`);
    }
    if (toBaseUnits(request.amount, USDC_DECIMALS) === 0n) {
      throw new Error('This merchant asks for 0 USDC, so there’s nothing to pay.');
    }
  }
}

/**
 * Validasi request + cek likuiditas token sebelum pembeli diminta tanda tangan, dan hitung fee Tapdrop untuk
 * pembayar ini. Melempar Error dengan pesan yang bisa langsung ditampilkan ke pembeli.
 */
export async function preparePayment(
  request: TransferRequest,
  payWith: WalletToken,
  payer: PublicKey,
  amountOverride?: string,
): Promise<PaymentPlan> {
  // Sudah dicek saat link dibaca; diulang di sini supaya tagihan selain USDC tidak pernah dibayar.
  assertPayableRequest(request);
  const amount = request.amount ?? amountOverride;
  if (!amount) throw new Error('Enter an amount first.');
  const usdcUnits = toBaseUnits(amount, USDC_DECIMALS);
  if (usdcUnits <= 0n) throw new Error('The amount must be greater than 0.');
  // Pembeli tetap membayar harga penuh: cek saldo dan quote swap di bawah memakai usdcUnits, bukan bagian merchant.
  const feeUnits = invoiceFee(request, usdcUnits, payer);

  // Bayar langsung pakai USDC: tidak perlu swap.
  if (payWith.mint === USDC_MINT.toBase58()) {
    if (payWith.uiAmount < Number(amount)) throw new Error('Not enough USDC.');
    return { request, amount, usdcUnits, feeUnits, payWith, maxInputUi: Number(amount) };
  }

  if (!SWAP_ENABLED) {
    throw new Error('On devnet you can only pay with USDC. Token swaps work on mainnet.');
  }

  // Cek 1: CoinGecko, apakah token ini cukup likuid?
  const liquidity = await checkTokenLiquidity(payWith.mint);
  if (!liquidity.ok) throw new Error(`${payWith.symbol} not accepted: ${liquidity.reason}`);

  // Cek 2: Jupiter, apakah swap senilai ini dampak harganya wajar?
  const quote = await quoteExactOut(payWith.mint, USDC_MINT.toBase58(), usdcUnits);
  const priceImpact = Number(quote.priceImpactPct);
  if (priceImpact > MAX_PRICE_IMPACT) {
    throw new Error(
      `${payWith.symbol} not accepted: ${(priceImpact * 100).toFixed(2)}% price impact is too high.`,
    );
  }

  const maxInputUi = Number(quote.otherAmountThreshold) / 10 ** payWith.decimals;
  if (maxInputUi > payWith.uiAmount) {
    throw new Error(`Not enough ${payWith.symbol} (need ~${maxInputUi.toFixed(6)}).`);
  }

  return { request, amount, usdcUnits, feeUnits, payWith, maxInputUi, quote, priceImpact };
}

/**
 * Instruksi kita setelah swap (buat akun USDC merchant dan wallet fee kalau belum ada, plus dua transfer) makan
 * sampai ~65k CU, padahal batas CU dari Jupiter (dynamicComputeUnitLimit) cuma dihitung buat swap-nya. Tanpa
 * tambahan ini, pembayaran yang membuat akun baru bisa gagal di jaringan karena kehabisan CU.
 */
const EXTRA_COMPUTE_UNITS = 80_000;
/** Batas CU satu transaksi Solana. */
const MAX_COMPUTE_UNITS = 1_400_000;
/** SetComputeUnitLimit di program Compute Budget: byte pertama 2, lalu jumlah CU (u32 little-endian). */
const SET_COMPUTE_UNIT_LIMIT = 2;
/** SetComputeUnitPrice: byte pertama 3, lalu harga per CU dalam microLamports (u64 little-endian). */
const SET_COMPUTE_UNIT_PRICE = 3;

function isBudgetIx(ix: TransactionInstruction, kind: number, size: number): boolean {
  return ix.programId.equals(ComputeBudgetProgram.programId) && ix.data.length >= size && ix.data[0] === kind;
}

/**
 * Fee prioritas = harga per CU x batas CU, dan Jupiter menghitung harganya dari batas CU-nya sendiri. Jadi waktu
 * batasnya ditambah, harganya diturunkan sebanding: total fee prioritas pembeli tetap sebesar hitungan Jupiter
 * (tanpa ini ikut naik, sampai ~0.004 SOL per pembayaran waktu jaringan padat).
 */
function withComputeMargin(instructions: TransactionInstruction[]): TransactionInstruction[] {
  const limitIx = instructions.find((ix) => isBudgetIx(ix, SET_COMPUTE_UNIT_LIMIT, 5));
  if (!limitIx) return instructions;
  const before = limitIx.data.readUInt32LE(1);
  const after = Math.min(before + EXTRA_COMPUTE_UNITS, MAX_COMPUTE_UNITS);
  return instructions.map((ix) => {
    if (ix === limitIx) return ComputeBudgetProgram.setComputeUnitLimit({ units: after });
    if (!isBudgetIx(ix, SET_COMPUTE_UNIT_PRICE, 9)) return ix;
    const microLamports = (ix.data.readBigUInt64LE(1) * BigInt(before)) / BigInt(after);
    return ComputeBudgetProgram.setComputeUnitPrice({ microLamports });
  });
}

/** Batas akun yang boleh dikunci satu transaksi. */
const MAX_TX_ACCOUNTS = 64;
const ROUTE_TOO_LARGE = 'This token’s swap route is too large for one transaction. Try USDC or another token.';

/**
 * Transaksi yang lewat 1232 byte atau mengunci terlalu banyak akun pasti ditolak jaringan. Ditolak di sini, sebelum
 * wallet dibuka, dengan pesan yang jelas, bukan error serialisasi mentah dari wallet.
 */
function assertFitsInOneTransaction(transaction: VersionedTransaction): void {
  let bytes: number;
  try {
    bytes = transaction.serialize().length;
  } catch {
    bytes = Infinity; // Pesan v0 yang lewat 1232 byte melempar RangeError waktu diserialisasi.
  }
  const { staticAccountKeys, addressTableLookups } = transaction.message;
  const accounts =
    staticAccountKeys.length +
    addressTableLookups.reduce((n, l) => n + l.writableIndexes.length + l.readonlyIndexes.length, 0);
  if (bytes > PACKET_DATA_SIZE || accounts > MAX_TX_ACCOUNTS) throw new Error(ROUTE_TOO_LARGE);
}

/** Error dari guard di atas. Quote ulang tidak menolong (rutenya tetap sama), jadi pembeli harus memilih token lain. */
export function isRouteTooLarge(e: unknown): boolean {
  return e instanceof Error && e.message === ROUTE_TOO_LARGE;
}

/**
 * Satu transaksi atomik:
 *   [compute budget] -> [setup Jupiter] -> [swap token -> USDC milik pembeli]
 *   -> [buat akun USDC merchant kalau belum ada] -> [transfer USDC ke merchant + reference]
 *   -> [tagihan Tapdrop: buat akun USDC wallet fee kalau belum ada -> transfer fee 1%]
 *   -> [cleanup Jupiter]
 * Kalau satu langkah gagal, semuanya batal, jadi pembeli tidak pernah "swap tapi belum bayar", dan merchant
 * tidak pernah menerima 99% tanpa fee-nya ikut terbayar (layar Receive menolak yang begitu).
 */
export async function buildPaymentTransaction(
  connection: Connection,
  plan: PaymentPlan,
  payer: PublicKey,
) {
  const { request, usdcUnits } = plan;
  // Fee Tapdrop dipotong dari bagian merchant; pembeli tetap membayar usdcUnits (lihat fee.ts).
  const feeUnits = FEE_WALLET ? plan.feeUnits : 0n;
  const merchantUsdc = getAssociatedTokenAddressSync(USDC_MINT, request.recipient, true);
  const payerUsdc = getAssociatedTokenAddressSync(USDC_MINT, payer);

  const transfer = createTransferCheckedInstruction(
    payerUsdc,
    USDC_MINT,
    merchantUsdc,
    payer,
    usdcUnits - feeUnits,
    USDC_DECIMALS,
  );
  // Reference Solana Pay: akun read-only tambahan supaya merchant bisa menemukan transaksi ini.
  for (const ref of request.references) {
    transfer.keys.push({ pubkey: ref, isSigner: false, isWritable: false });
  }
  const createMerchantAta = createAssociatedTokenAccountIdempotentInstruction(
    payer,
    merchantUsdc,
    request.recipient,
    USDC_MINT,
  );
  const feeTransfer: TransactionInstruction[] = [];
  if (FEE_WALLET && feeUnits > 0n) {
    const feeUsdc = getAssociatedTokenAddressSync(USDC_MINT, FEE_WALLET, true);
    feeTransfer.push(
      // Akun USDC wallet fee dibuat sekali kalau belum ada (sewanya dibayar pembeli yang pertama).
      createAssociatedTokenAccountIdempotentInstruction(payer, feeUsdc, FEE_WALLET, USDC_MINT),
      createTransferCheckedInstruction(payerUsdc, USDC_MINT, feeUsdc, payer, feeUnits, USDC_DECIMALS),
    );
  }

  let instructions: TransactionInstruction[];
  let lookupTables: AddressLookupTableAccount[] = [];

  if (plan.quote) {
    const swap = await getSwapInstructions(plan.quote, payer);
    instructions = [
      ...withComputeMargin(swap.computeBudget),
      ...swap.setup,
      swap.swap,
      createMerchantAta,
      transfer,
      ...feeTransfer,
      ...swap.cleanup,
    ];
    const tables = await Promise.all(
      swap.lookupTables.map((a) => connection.getAddressLookupTable(a)),
    );
    lookupTables = tables
      .map((t) => t.value)
      .filter((t): t is AddressLookupTableAccount => t !== null);
  } else {
    instructions = [createMerchantAta, transfer, ...feeTransfer];
  }

  // Slot saat blockhash diambil ikut dikembalikan: wallet butuh ini sebagai minContextSlot.
  const {
    context: { slot: minContextSlot },
    value: { blockhash, lastValidBlockHeight },
  } = await connection.getLatestBlockhashAndContext('confirmed');
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message(lookupTables);
  const transaction = new VersionedTransaction(message);
  assertFitsInOneTransaction(transaction);

  return {
    transaction,
    blockhash,
    lastValidBlockHeight,
    minContextSlot,
  };
}

/** Transaksi masuk ke jaringan tapi gagal (mis. swap kena batas slippage): USDC-nya tidak terkirim. */
const FAILED_ON_CHAIN =
  'The payment failed on the network, so no USDC was sent (only the network fee was charged). Try again.';

/** Jeda sebelum menunggu lagi kegagalan yang belum terkonfirmasi (kira-kira satu slot). */
const RECHECK_MS = 400;
/** Berapa kali status dibaca ulang setelah blockhash kedaluwarsa, sebelum transaksinya dianggap tidak masuk. */
const EXPIRY_RECHECKS = 5;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Hasil transaksi yang sudah pasti: err-nya (null = berhasil) kalau sudah 'confirmed'/'finalized';
 * undefined kalau belum pasti (masih 'processed', hilang, atau status gagal dibaca).
 */
async function settledError(connection: Connection, signature: string): Promise<TransactionError | null | undefined> {
  try {
    const { value } = await connection.getSignatureStatus(signature, { searchTransactionHistory: true });
    if (value?.confirmationStatus === 'confirmed' || value?.confirmationStatus === 'finalized') return value.err;
  } catch {
    // Jaringan putus sebentar: hasilnya ditunggu lagi, bukan dianggap gagal.
  }
  return undefined;
}

/**
 * Tunggu sampai transaksi pembayaran terkonfirmasi, dan pastikan transaksinya berhasil. Kalau kabarnya
 * datang lewat websocket (sudah 'confirmed'), confirmTransaction (web3.js 1.x) selesai normal dengan
 * value.err terisi untuk transaksi yang gagal. Cek status pertamanya justru melempar objek TransactionError
 * mentah (bukan Error) begitu melihat kegagalan, juga yang baru 'processed': blok itu masih bisa batal, lalu
 * transaksinya masuk blok lain dan berhasil (mis. swap yang tadinya kena batas slippage). Kegagalan seperti
 * itu baru dipercaya setelah terkonfirmasi; sebelum itu ditunggu lagi sampai blockhash-nya kedaluwarsa.
 * Pembeli tidak boleh membaca "no USDC was sent" lalu membayar dua kali.
 *
 * Kedaluwarsa diputuskan web3.js dari tinggi blok saja, tanpa membaca status transaksinya lagi. Kalau kabar
 * websocket tidak pernah datang (koneksi putus lalu tersambung lagi tidak mengirim ulang konfirmasi yang sudah
 * lewat), pembayaran yang sudah masuk ikut tampil "expired". Jadi statusnya dibaca ulang dulu; baru kalau
 * tetap tidak terkonfirmasi, error kedaluwarsa diteruskan (supaya pembeli tidak "Try paying again" dua kali).
 */
export async function confirmPayment(
  connection: Connection,
  strategy: BlockheightBasedTransactionConfirmationStrategy,
): Promise<void> {
  for (;;) {
    let failed: TransactionError | null | undefined;
    try {
      failed = (await connection.confirmTransaction(strategy)).value.err;
    } catch (e) {
      if (e instanceof TransactionExpiredBlockheightExceededError) {
        for (let i = 0; failed === undefined && i < EXPIRY_RECHECKS; i++) {
          if (i > 0) await wait(RECHECK_MS);
          failed = await settledError(connection, strategy.signature);
        }
        // Tetap Error kedaluwarsa yang asli, untuk friendlyError.
        if (failed === undefined) throw e;
      } else if (e instanceof Error) {
        throw e;
      } else {
        failed = await settledError(connection, strategy.signature);
        if (failed === undefined) {
          await wait(RECHECK_MS);
          continue;
        }
      }
    }
    if (failed) throw new Error(FAILED_ON_CHAIN);
    return;
  }
}

export function describePlan(plan: PaymentPlan): string {
  if (!plan.quote) return `${plan.amount} USDC`;
  return `max ${plan.maxInputUi.toFixed(6)} ${plan.payWith.symbol} → ${plan.amount} USDC`;
}
