import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol-web3js';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { APP_IDENTITY, MWA_CHAIN } from './config';

/**
 * Mobile Wallet Adapter: app kita tidak pernah memegang private key.
 * Wallet di HP (di Seeker: Seed Vault) yang menampilkan konfirmasi dan menandatangani.
 */
let session: { authToken: string; publicKey: PublicKey } | null = null;

export function connectedWallet(): PublicKey | null {
  return session?.publicKey ?? null;
}

export async function connectWallet(): Promise<PublicKey> {
  return transact(async (wallet) => {
    const auth = await wallet.authorize({
      chain: MWA_CHAIN,
      identity: APP_IDENTITY,
      auth_token: session?.authToken,
    });
    const publicKey = new PublicKey(Buffer.from(auth.accounts[0].address, 'base64'));
    session = { authToken: auth.auth_token, publicKey };
    return publicKey;
  });
}

export function disconnectWallet() {
  session = null;
}

/** Wallet menandatangani lalu mengirim transaksi. Mengembalikan signature (base58). */
export async function signAndSend(tx: VersionedTransaction): Promise<string> {
  return transact(async (wallet) => {
    const auth = await wallet.authorize({
      chain: MWA_CHAIN,
      identity: APP_IDENTITY,
      auth_token: session?.authToken,
    });
    session = {
      authToken: auth.auth_token,
      publicKey: new PublicKey(Buffer.from(auth.accounts[0].address, 'base64')),
    };
    const [signature] = await wallet.signAndSendTransactions({ transactions: [tx] });
    return signature;
  });
}
