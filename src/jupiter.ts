import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { JUPITER_API_KEY, JUPITER_BASE_URL, SLIPPAGE_BPS } from './config';

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (JUPITER_API_KEY) h['x-api-key'] = JUPITER_API_KEY;
  return h;
}

export type JupiterQuote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: 'ExactIn' | 'ExactOut';
  priceImpactPct: string;
  [k: string]: unknown;
};

/**
 * Quote "ExactOut": merchant harus menerima tepat `usdcAmount`, Jupiter menghitung
 * berapa token input yang dibutuhkan (plus slippage maksimal).
 */
export async function quoteExactOut(
  inputMint: string,
  outputMint: string,
  outAmount: bigint,
): Promise<JupiterQuote> {
  const qs =
    `inputMint=${inputMint}&outputMint=${outputMint}&amount=${outAmount.toString()}` +
    `&swapMode=ExactOut&slippageBps=${SLIPPAGE_BPS}`;
  const res = await fetch(`${JUPITER_BASE_URL}/quote?${qs}`, { headers: headers() });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jupiter can’t swap this token yet (${res.status}): ${text.slice(0, 120)}`);
  }
  return res.json();
}

type RawIx = {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
};

type SwapInstructionsResponse = {
  computeBudgetInstructions?: RawIx[];
  setupInstructions?: RawIx[];
  swapInstruction: RawIx;
  cleanupInstruction?: RawIx | null;
  otherInstructions?: RawIx[];
  addressLookupTableAddresses?: string[];
  error?: string;
};

function toIx(raw: RawIx): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(raw.programId),
    keys: raw.accounts.map((a) => ({
      pubkey: new PublicKey(a.pubkey),
      isSigner: a.isSigner,
      isWritable: a.isWritable,
    })),
    data: Buffer.from(raw.data, 'base64'),
  });
}

/**
 * Minta instruksi swap mentah (bukan transaksi jadi), supaya kita bisa menambahkan
 * transfer USDC ke merchant + reference Solana Pay di transaksi yang sama.
 */
export async function getSwapInstructions(quote: JupiterQuote, user: PublicKey) {
  const res = await fetch(`${JUPITER_BASE_URL}/swap-instructions`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  });
  const json = (await res.json()) as SwapInstructionsResponse;
  if (!res.ok || json.error) throw new Error(`Jupiter swap failed: ${json.error ?? res.status}`);

  return {
    computeBudget: (json.computeBudgetInstructions ?? []).map(toIx),
    setup: [...(json.otherInstructions ?? []), ...(json.setupInstructions ?? [])].map(toIx),
    swap: toIx(json.swapInstruction),
    cleanup: json.cleanupInstruction ? [toIx(json.cleanupInstruction)] : [],
    lookupTables: (json.addressLookupTableAddresses ?? []).map((a) => new PublicKey(a)),
  };
}
