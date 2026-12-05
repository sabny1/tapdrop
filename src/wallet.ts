import { transact, type Web3MobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol-web3js';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import * as SecureStore from 'expo-secure-store';
import { APP_IDENTITY, MWA_CHAIN } from './config';

/**
 * Mobile Wallet Adapter: app kita tidak pernah memegang private key.
 * Wallet di HP (di Seeker: Seed Vault) yang menampilkan konfirmasi dan menandatangani.
 *
 * Supaya wallet tetap terhubung setelah app ditutup, alamat publik + auth token dari
 * wallet disimpan di SecureStore. Auth token bukan kunci: wallet tetap meminta
 * persetujuan untuk setiap transaksi.
 */
type Session = { authToken: string; publicKey: PublicKey };
type Authorization = Awaited<ReturnType<Web3MobileWallet['authorize']>>;
const STORE_KEY = 'tappay.wallet-session';
const AUTHORIZATION_FAILED = -1; // kode protokol MWA: auth token ditolak / izin ditolak

let session: Session | null = null;
let restoring: Promise<void> | null = null;

export function connectedWallet(): PublicKey | null {
  return session?.publicKey ?? null;
}

/**
 * Muat sesi wallet yang tersimpan (penyimpanan dibaca sekali setiap app dibuka).
 * Selalu mengembalikan sesi terkini, termasuk wallet yang baru dihubungkan.
 */
export function restoreWallet(): Promise<PublicKey | null> {
  restoring ??= SecureStore.getItemAsync(STORE_KEY)
    .then((raw) => {
      if (raw && !session) {
        const saved = JSON.parse(raw) as { authToken: string; publicKey: string };
        session = { authToken: saved.authToken, publicKey: new PublicKey(saved.publicKey) };
      }
    })
    .catch(() => {});
  return restoring.then(connectedWallet);
}

function saveSession(authToken: string, publicKey: PublicKey) {
  session = { authToken, publicKey };
  SecureStore.setItemAsync(
    STORE_KEY,
    JSON.stringify({ authToken, publicKey: publicKey.toBase58() }),
  ).catch(() => {});
}

const short = (key: PublicKey) => {
  const s = key.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

/**
 * Minta izin ke wallet. Kalau ada auth token lama, wallet biasanya tidak bertanya ulang.
 * `expected` = akun yang wajib dipakai (saat bayar). Kalau wallet menjawab dengan akun lain,
 * sesi lama tidak diubah, supaya akun di Tapdrop tidak berganti diam-diam.
 */
async function authorize(wallet: Web3MobileWallet, expected?: PublicKey): Promise<PublicKey> {
  const params = { chain: MWA_CHAIN, identity: APP_IDENTITY } as const;
  let auth: Authorization | null = null;
  if (session?.authToken) {
    try {
      auth = await wallet.authorize({ ...params, auth_token: session.authToken });
    } catch (e) {
      // Token lama ditolak (mis. izin dicabut di wallet): minta izin baru sekali.
      if ((e as { code?: unknown })?.code !== AUTHORIZATION_FAILED) throw e;
    }
  }
  auth ??= await wallet.authorize(params);
  const publicKey = new PublicKey(Buffer.from(auth.accounts[0].address, 'base64'));
  if (expected && !publicKey.equals(expected)) {
    throw new Error(
      `The active wallet account (${short(publicKey)}) doesn’t match the one in Tapdrop (${short(expected)}). ` +
        'Switch accounts in your wallet, or disconnect and connect again.',
    );
  }
  saveSession(auth.auth_token, publicKey);
  return publicKey;
}

export async function connectWallet(): Promise<PublicKey> {
  return transact((wallet) => authorize(wallet));
}

/** Lupakan wallet di HP ini (izin di aplikasi wallet tidak diubah). */
export async function disconnectWallet(): Promise<void> {
  session = null;
  restoring = Promise.resolve();
  await SecureStore.deleteItemAsync(STORE_KEY).catch(() => {});
}

/**
 * Wallet menandatangani lalu mengirim transaksi. Mengembalikan signature (base58).
 * `minContextSlot` wajib diisi: tanpa itu Phantom terbuka tapi layar persetujuannya tidak
 * pernah muncul (solana-mobile/mobile-wallet-adapter#1146).
 */
export async function signAndSend(tx: VersionedTransaction, minContextSlot: number): Promise<string> {
  return transact(async (wallet) => {
    // Fee payer = akun pembeli yang dipakai waktu transaksi dibangun.
    await authorize(wallet, tx.message.staticAccountKeys[0]);
    const [signature] = await wallet.signAndSendTransactions({ transactions: [tx], minContextSlot });
    return signature;
  });
}
