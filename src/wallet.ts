import { transact, type Web3MobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol-web3js';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getMwaWallets, resolveWalletLink, type InstalledWallet } from '../modules/wallet-detect';
import { APP_IDENTITY, MWA_CHAIN } from './config';

/**
 * Mobile Wallet Adapter: app kita tidak pernah memegang private key.
 * Wallet di HP (di Seeker: Seed Vault Wallet) yang menampilkan konfirmasi dan menandatangani.
 *
 * Login = menghubungkan wallet. Supaya tetap masuk setelah app ditutup, alamat publik, auth token
 * dari wallet, dan wallet mana yang dipakai disimpan di SecureStore. Auth token bukan kunci:
 * wallet tetap meminta persetujuan untuk setiap transaksi.
 */

/** Cara login. 'seeker': Seed Vault Wallet bawaan Seeker; 'other': wallet pilihan Android. */
export type LoginMethod = 'seeker' | 'other';

/**
 * App Link resmi Solana Mobile untuk wallet tersertifikasi (Seed Vault Wallet di Seeker), sama
 * dengan yang dipakai SDK Seeker Connect. Android membukanya langsung di wallet itu tanpa dialog
 * pilihan wallet. Di HP lain link ini jatuh ke browser, jadi hanya dipakai setelah
 * resolveWalletLink memastikan tujuannya memang wallet MWA.
 */
export const SEEKER_WALLET_URI = 'https://connect.solanamobile.com';

/** HP Solana Seeker (Build.MODEL). Hanya untuk tampilan: nilainya bisa dipalsukan. */
export const IS_SEEKER = Platform.OS === 'android' && Platform.constants.Model === 'Seeker';

export type WalletSession = {
  publicKey: PublicKey;
  method: LoginMethod;
  /** Nama app wallet kalau diketahui, mis. "Seed Vault Wallet" atau "Phantom". */
  walletName: string | null;
};

type StoredSession = WalletSession & {
  authToken: string;
  /** wallet_uri_base dari wallet (App Link-nya), hanya kalau Android mengarahkannya ke wallet MWA. */
  walletUri: string | null;
  /** Package wallet yang dipakai saat login, kalau diketahui. */
  walletPackage: string | null;
};

type Authorization = Awaited<ReturnType<Web3MobileWallet['authorize']>>;
type AssociationConfig = { baseUri: string } | undefined;

const STORE_KEY = 'tappay.wallet-session';
const AUTHORIZATION_FAILED = -1; // kode protokol MWA: auth token ditolak / izin ditolak

/** Tombol Seeker ditekan tapi Android tidak (lagi) mengarahkan App Link-nya ke wallet. */
export const SEEKER_WALLET_UNAVAILABLE = 'TAPDROP_SEEKER_WALLET_UNAVAILABLE';

let session: StoredSession | null = null;
let restoring: Promise<void> | null = null;

function publicSession(s: StoredSession): WalletSession {
  return { publicKey: s.publicKey, method: s.method, walletName: s.walletName };
}

function parseSession(raw: string): StoredSession | null {
  try {
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const authToken = text(saved.authToken);
    const address = text(saved.publicKey);
    if (!authToken || !address) return null;
    return {
      authToken,
      publicKey: new PublicKey(address),
      // Sesi dari versi lama (sebelum ada login) tidak menyimpan metode: anggap wallet biasa.
      method: saved.method === 'seeker' ? 'seeker' : 'other',
      walletName: text(saved.walletName),
      walletUri: text(saved.walletUri),
      walletPackage: text(saved.walletPackage),
    };
  } catch {
    return null;
  }
}

function storeSession(s: StoredSession) {
  session = s;
  SecureStore.setItemAsync(STORE_KEY, JSON.stringify({ ...s, publicKey: s.publicKey.toBase58() })).catch(() => {});
}

/**
 * Muat sesi yang tersimpan (penyimpanan dibaca sekali setiap app dibuka).
 * Selalu mengembalikan sesi terkini, termasuk wallet yang baru dihubungkan.
 */
export function restoreWallet(): Promise<WalletSession | null> {
  restoring ??= SecureStore.getItemAsync(STORE_KEY)
    .then((raw) => {
      if (raw && !session) session = parseSession(raw);
    })
    .catch(() => {});
  return restoring.then(() => (session ? publicSession(session) : null));
}

export type WalletOptions = {
  /** Wallet yang akan dibuka tombol Seeker; null = tombolnya jangan ditampilkan. */
  seeker: InstalledWallet | null;
  /** Semua wallet MWA yang terpasang; null = tidak bisa dicek (mis. build tanpa modul native). */
  installed: InstalledWallet[] | null;
};

/** Cek wallet yang tersedia untuk layar login, tanpa membuka app apa pun. */
export function detectWallets(): WalletOptions {
  return { seeker: resolveWalletLink(SEEKER_WALLET_URI), installed: getMwaWallets() };
}

/** wallet_uri_base dari wallet, hanya kalau https dan Android mengarahkannya ke wallet MWA. */
function verifiedWalletLink(uri: string | undefined): InstalledWallet | null {
  if (__DEV__) console.log('[Tapdrop] wallet_uri_base:', uri ?? '(none)');
  if (!uri || !/^https:\/\/[^/]+/i.test(uri)) return null;
  return resolveWalletLink(uri);
}

/**
 * Cara membuka wallet milik sesi ini. Target pasti (tanpa dialog pilihan) hanya dipakai kalau
 * Android saat ini masih mengarahkannya ke wallet yang sama; kalau tidak, Android yang memilih.
 */
function associationFor(s: StoredSession | null): AssociationConfig {
  if (!s) return undefined;
  if (s.walletUri) {
    const target = resolveWalletLink(s.walletUri);
    if (target && (!s.walletPackage || target.packageName === s.walletPackage)) return { baseUri: s.walletUri };
  }
  if (s.method === 'seeker') {
    const target = resolveWalletLink(SEEKER_WALLET_URI);
    if (target && (!s.walletPackage || target.packageName === s.walletPackage)) return { baseUri: SEEKER_WALLET_URI };
  }
  return undefined;
}

const short = (key: PublicKey) => {
  const s = key.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

function accountOf(auth: Authorization): PublicKey {
  const account = auth.accounts[0];
  if (!account) throw new Error('The wallet didn’t share an account. Try again.');
  return new PublicKey(Buffer.from(account.address, 'base64'));
}

/**
 * Login: minta izin ke wallet. 'seeker' membuka Seed Vault Wallet langsung lewat App Link
 * Solana Mobile; 'other' membiarkan Android memilih (dialog pilihan, atau wallet default).
 */
export async function connectWallet(method: LoginMethod): Promise<WalletSession> {
  // Tombol Seeker hanya tampil kalau link-nya terverifikasi; dicek lagi tepat sebelum dipakai
  // supaya tidak pernah membuka browser (mis. wallet baru saja dihapus).
  const seeker = method === 'seeker' ? resolveWalletLink(SEEKER_WALLET_URI) : null;
  if (method === 'seeker' && !seeker) {
    throw Object.assign(new Error('Seed Vault Wallet isn’t available on this phone.'), {
      code: SEEKER_WALLET_UNAVAILABLE,
    });
  }
  const config: AssociationConfig = seeker ? { baseUri: SEEKER_WALLET_URI } : undefined;

  return transact(async (wallet) => {
    const auth = await wallet.authorize({ chain: MWA_CHAIN, identity: APP_IDENTITY });
    const publicKey = accountOf(auth);
    const link = verifiedWalletLink(auth.wallet_uri_base);
    const installed = getMwaWallets();
    const only = installed?.length === 1 ? installed[0] : null;
    const next: StoredSession = {
      authToken: auth.auth_token,
      publicKey,
      method,
      // Lewat dialog pilihan Android, wallet yang dipilih hanya diketahui dari App Link-nya
      // atau kalau cuma ada satu wallet terpasang.
      walletName: seeker?.label ?? link?.label ?? only?.label ?? null,
      walletUri: link ? (auth.wallet_uri_base ?? null) : null,
      walletPackage: seeker?.packageName ?? link?.packageName ?? only?.packageName ?? null,
    };
    storeSession(next);
    return publicSession(next);
  }, config);
}

/** Logout: lupakan wallet di HP ini (izin di aplikasi wallet tidak diubah). */
export async function disconnectWallet(): Promise<void> {
  session = null;
  restoring = Promise.resolve();
  await SecureStore.deleteItemAsync(STORE_KEY).catch(() => {});
}

/**
 * Minta izin ulang dengan auth token tersimpan (wallet biasanya tidak bertanya lagi). Akunnya wajib
 * `expected`: kalau wallet menjawab dengan akun lain, sesi tidak diubah supaya akun di Tapdrop
 * tidak berganti diam-diam.
 */
async function reauthorize(wallet: Web3MobileWallet, current: StoredSession | null, expected: PublicKey) {
  const params = { chain: MWA_CHAIN, identity: APP_IDENTITY } as const;
  let auth: Authorization | null = null;
  if (current?.authToken) {
    try {
      auth = await wallet.authorize({ ...params, auth_token: current.authToken });
    } catch (e) {
      // Token lama ditolak (mis. izin dicabut di wallet): minta izin baru sekali.
      if ((e as { code?: unknown })?.code !== AUTHORIZATION_FAILED) throw e;
    }
  }
  auth ??= await wallet.authorize(params);
  const publicKey = accountOf(auth);
  if (!publicKey.equals(expected)) {
    throw new Error(
      `The active wallet account (${short(publicKey)}) doesn’t match the one in Tapdrop (${short(expected)}). ` +
        'Switch accounts in your wallet, or log out and connect again.',
    );
  }
  // Token baru dari wallet. Jangan hidupkan lagi sesi yang sudah logout selama wallet terbuka.
  if (current && session === current) storeSession({ ...current, authToken: auth.auth_token, publicKey });
}

/**
 * Wallet menandatangani lalu mengirim transaksi. Mengembalikan signature (base58).
 * `minContextSlot` wajib diisi: tanpa itu Phantom terbuka tapi layar persetujuannya tidak
 * pernah muncul (solana-mobile/mobile-wallet-adapter#1146).
 */
export async function signAndSend(tx: VersionedTransaction, minContextSlot: number): Promise<string> {
  const current = session;
  return transact(async (wallet) => {
    // Fee payer = akun pembeli yang dipakai waktu transaksi dibangun.
    await reauthorize(wallet, current, tx.message.staticAccountKeys[0]);
    const [signature] = await wallet.signAndSendTransactions({ transactions: [tx], minContextSlot });
    return signature;
  }, associationFor(current));
}
