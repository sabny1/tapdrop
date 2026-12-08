import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { API_HEADERS, JUPITER_BASE_URL, JUPITER_MAX_ACCOUNTS, SLIPPAGE_BPS } from './config';
import { httpError } from './errors';

// Lewat proxy Tapdrop kalau diatur (config.ts): key Jupiter ditambahkan di server, bukan di app.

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
    `&swapMode=ExactOut&slippageBps=${SLIPPAGE_BPS}&maxAccounts=${JUPITER_MAX_ACCOUNTS}`;
  const res = await fetch(`${JUPITER_BASE_URL}/quote?${qs}`, { headers: API_HEADERS });
  if (!res.ok) {
    // 400 = Jupiter menolak token/jumlah ini (mis. "Could not find any route"). Status lain (proxy,
    // batas permintaan, server) diubah friendlyError jadi pesan umum; isi jawabannya tidak ditampilkan.
    const body = await res.json().catch(() => null);
    const reason = typeof body?.error === 'string' ? body.error.slice(0, 120) : '';
    throw httpError(
      res.status === 400 && reason ? `Jupiter can’t swap this token: ${reason}` : `Swap quote failed (${res.status})`,
      res.status,
    );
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
    headers: { ...API_HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  });
  // Jawaban gagal belum tentu JSON (mis. halaman error Cloudflare), jadi json() tidak boleh melempar.
  const json = (await res.json().catch(() => ({}))) as SwapInstructionsResponse;
  if (!res.ok || json.error || !json.swapInstruction) {
    throw httpError(`Jupiter swap failed: ${json.error ?? res.status}`, res.status);
  }

  return {
    computeBudget: (json.computeBudgetInstructions ?? []).map(toIx),
    setup: [...(json.otherInstructions ?? []), ...(json.setupInstructions ?? [])].map(toIx),
    swap: toIx(json.swapInstruction),
    cleanup: json.cleanupInstruction ? [toIx(json.cleanupInstruction)] : [],
    lookupTables: (json.addressLookupTableAddresses ?? []).map((a) => new PublicKey(a)),
  };
}
