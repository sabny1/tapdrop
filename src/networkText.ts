import { CLUSTER } from './config';

// Teks yang beda antara devnet (uang tes dari faucet) dan mainnet (uang asli). Build mainnet tidak boleh
// nyuruh orang ke faucet devnet atau bilang saldonya uang tes.
const DEVNET = CLUSTER === 'devnet';

/** Keterangan baris Network di Profile. */
export const NETWORK_NOTE = DEVNET ? 'Test money, not real funds' : 'Real funds';

/** Wallet yang sama sekali tidak punya token. */
export const EMPTY_WALLET = DEVNET
  ? 'This wallet is empty. Top it up from a devnet faucet first.'
  : 'This wallet is empty. Add USDC or another token, plus a little SOL for network fees.';

/** SOL tidak cukup untuk biaya jaringan atau sewa akun token. */
export const NO_SOL_FOR_FEES = DEVNET
  ? 'Not enough SOL for network fees. Get devnet SOL from a faucet first.'
  : 'Not enough SOL for network fees. Add a little SOL to this wallet first.';
