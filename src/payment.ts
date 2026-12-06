import {
  AddressLookupTableAccount,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  CLUSTER,
  KNOWN_SYMBOLS,
  MAX_PRICE_IMPACT,
  SWAP_ENABLED,
  USDC_DECIMALS,
  USDC_MINT,
  WSOL_MINT,
  symbolFor,
} from './config';
import { checkTokenLiquidity } from './coingecko';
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
  usdcUnits: bigint;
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
 * Validasi request + cek likuiditas token sebelum pembeli diminta tanda tangan.
 * Melempar Error dengan pesan yang bisa langsung ditampilkan ke pembeli.
 */
export async function preparePayment(
  request: TransferRequest,
  payWith: WalletToken,
  amountOverride?: string,
): Promise<PaymentPlan> {
  // Sudah dicek saat link dibaca; diulang di sini supaya tagihan selain USDC tidak pernah dibayar.
  assertPayableRequest(request);
  const amount = request.amount ?? amountOverride;
  if (!amount) throw new Error('Enter an amount first.');
  const usdcUnits = toBaseUnits(amount, USDC_DECIMALS);
  if (usdcUnits <= 0n) throw new Error('The amount must be greater than 0.');

  // Bayar langsung pakai USDC: tidak perlu swap.
  if (payWith.mint === USDC_MINT.toBase58()) {
    if (payWith.uiAmount < Number(amount)) throw new Error('Not enough USDC.');
    return { request, amount, usdcUnits, payWith, maxInputUi: Number(amount) };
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

  return { request, amount, usdcUnits, payWith, maxInputUi, quote, priceImpact };
}

/**
 * Satu transaksi atomik:
 *   [compute budget] -> [setup Jupiter] -> [swap token -> USDC milik pembeli]
 *   -> [buat akun USDC merchant kalau belum ada] -> [transfer USDC ke merchant + reference]
 *   -> [cleanup Jupiter]
 * Kalau satu langkah gagal, semuanya batal, jadi pembeli tidak pernah "swap tapi belum bayar".
 */
export async function buildPaymentTransaction(
  connection: Connection,
  plan: PaymentPlan,
  payer: PublicKey,
) {
  const { request, usdcUnits } = plan;
  const merchantUsdc = getAssociatedTokenAddressSync(USDC_MINT, request.recipient, true);
  const payerUsdc = getAssociatedTokenAddressSync(USDC_MINT, payer);

  const transfer = createTransferCheckedInstruction(
    payerUsdc,
    USDC_MINT,
    merchantUsdc,
    payer,
    usdcUnits,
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

  let instructions: TransactionInstruction[];
  let lookupTables: AddressLookupTableAccount[] = [];

  if (plan.quote) {
    const swap = await getSwapInstructions(plan.quote, payer);
    instructions = [
      ...swap.computeBudget,
      ...swap.setup,
      swap.swap,
      createMerchantAta,
      transfer,
      ...swap.cleanup,
    ];
    const tables = await Promise.all(
      swap.lookupTables.map((a) => connection.getAddressLookupTable(a)),
    );
    lookupTables = tables
      .map((t) => t.value)
      .filter((t): t is AddressLookupTableAccount => t !== null);
  } else {
    instructions = [createMerchantAta, transfer];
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

  return {
    transaction: new VersionedTransaction(message),
    blockhash,
    lastValidBlockHeight,
    minContextSlot,
  };
}

export function describePlan(plan: PaymentPlan): string {
  if (!plan.quote) return `${plan.amount} USDC`;
  return `max ${plan.maxInputUi.toFixed(6)} ${plan.payWith.symbol} → ${plan.amount} USDC`;
}
