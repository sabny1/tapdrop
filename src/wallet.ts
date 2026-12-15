import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import {
  transact,
  type MobileWalletProviderState,
  type Web3MobileWallet,
  type WalletAuthorization,
} from '@wallet-ui/react-native-web3js';
import { Buffer } from 'buffer';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getMwaWallets, resolveWalletLink, type InstalledWallet } from '../modules/wallet-detect';

/**
 * Mobile Wallet Adapter: app kita tidak pernah memegang private key. Wallet di HP (di Seeker: Seed
 * Vault Wallet) yang menampilkan konfirmasi dan menandatangani.
 *
 * Izin wallet (akun + auth token) dipegang MobileWalletProvider dari template Solana Mobile
 * (@wallet-ui/react-native-web3js), disimpan di SecureStore lewat walletCache.ts. Tapdrop
 * menambahkan Seeker Connect: wallet dibuka langsung lewat App Link-nya tanpa dialog pilihan
 * Android, dan akun yang menandatangani dijaga tetap akun yang login di Tapdrop.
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

/** Tombol Seeker ditekan tapi Android tidak (lagi) mengarahkan App Link-nya ke wallet. */
export const SEEKER_WALLET_UNAVAILABLE = 'TAPDROP_SEEKER_WALLET_UNAVAILABLE';

export type WalletSession = {
  publicKey: PublicKey;
  method: LoginMethod;
  /** Nama app wallet kalau diketahui, mis. "Seed Vault Wallet" atau "Phantom". */
  walletName: string | null;
};

/** Wallet mana yang dipakai login. Disimpan terpisah dari izin wallet milik MobileWalletProvider. */
export type WalletInfo = {
  method: LoginMethod;
  walletName: string | null;
  /** wallet_uri_base dari wallet (App Link-nya), hanya kalau Android mengarahkannya ke wallet MWA. */
  walletUri: string | null;
  /** Package wallet yang dipakai saat login, kalau diketahui. */
  walletPackage: string | null;
};

/** Bagian MobileWalletProvider yang dipakai di sini (dari useMobileWallet()). */
export type WalletContext = Pick<MobileWalletProviderState, 'store' | 'chain' | 'identity'>;

type AuthorizationResult = Awaited<ReturnType<Web3MobileWallet['authorize']>>;
type AssociationConfig = { baseUri: string } | undefined;

const INFO_KEY = 'tapdrop.wallet-info';
/** Sesi dari versi sebelum template (wallet.ts menyimpan semuanya sendiri). Dihapus, tidak dipakai lagi. */
const LEGACY_SESSION_KEY = 'tappay.wallet-session';
const AUTHORIZATION_FAILED = -1; // kode protokol MWA: auth token ditolak / izin ditolak

function parseInfo(raw: string): WalletInfo | null {
  try {
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    return {
      method: saved.method === 'seeker' ? 'seeker' : 'other',
      walletName: text(saved.walletName),
      walletUri: text(saved.walletUri),
      walletPackage: text(saved.walletPackage),
    };
  } catch {
    return null;
  }
}

/** Wallet yang dipakai login terakhir (null kalau belum ada atau tidak terbaca). */
export async function loadWalletInfo(): Promise<WalletInfo | null> {
  SecureStore.deleteItemAsync(LEGACY_SESSION_KEY).catch(() => {});
  const raw = await SecureStore.getItemAsync(INFO_KEY).catch(() => null);
  return raw ? parseInfo(raw) : null;
}

export function saveWalletInfo(info: WalletInfo | null) {
  const done = info ? SecureStore.setItemAsync(INFO_KEY, JSON.stringify(info)) : SecureStore.deleteItemAsync(INFO_KEY);
  done.catch(() => {});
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
 * Cara membuka wallet yang dipakai login. Target pasti (tanpa dialog pilihan) hanya dipakai kalau
 * Android saat ini masih mengarahkannya ke wallet yang sama; kalau tidak, Android yang memilih.
 */
function associationFor(info: WalletInfo | null): AssociationConfig {
  if (!info) return undefined;
  if (info.walletUri) {
    const target = resolveWalletLink(info.walletUri);
    if (target && (!info.walletPackage || target.packageName === info.walletPackage)) return { baseUri: info.walletUri };
  }
  if (info.method === 'seeker') {
    const target = resolveWalletLink(SEEKER_WALLET_URI);
    if (target && (!info.walletPackage || target.packageName === info.walletPackage)) return { baseUri: SEEKER_WALLET_URI };
  }
  return undefined;
}

const short = (key: PublicKey) => {
  const s = key.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

/**
 * Jawaban authorize dari wallet dalam bentuk yang disimpan MobileWalletProvider. Akun `prefer`
 * dipilih kalau wallet mengizinkannya; kalau tidak, akun pertama.
 */
function toAuthorization(result: AuthorizationResult, prefer?: PublicKey): WalletAuthorization {
  const accounts = result.accounts.map((account) => {
    const address = new PublicKey(Buffer.from(account.address, 'base64'));
    return { address, addressBase64: account.address, label: account.label, publicKey: address };
  });
  const first = accounts[0];
  if (!first) throw new Error('The wallet didn’t share an account. Try again.');
  const selectedAccount = (prefer && accounts.find((a) => a.address.equals(prefer))) || first;
  return { accounts, authToken: result.auth_token, selectedAccount };
}

/**
 * Login: minta izin ke wallet. 'seeker' membuka Seed Vault Wallet langsung lewat App Link
 * Solana Mobile; 'other' membiarkan Android memilih (dialog pilihan, atau wallet default).
 * Hasilnya belum disimpan: pemanggil yang menyimpannya ke MobileWalletProvider.
 */
export async function connectWallet(
  { chain, identity }: WalletContext,
  method: LoginMethod,
): Promise<{ authorization: WalletAuthorization; info: WalletInfo }> {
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
    const result = await wallet.authorize({ chain, identity });
    const authorization = toAuthorization(result);
    const link = verifiedWalletLink(result.wallet_uri_base);
    const installed = getMwaWallets();
    const only = installed?.length === 1 ? installed[0] : null;
    const info: WalletInfo = {
      method,
      // Lewat dialog pilihan Android, wallet yang dipilih hanya diketahui dari App Link-nya
      // atau kalau cuma ada satu wallet terpasang.
      walletName: seeker?.label ?? link?.label ?? only?.label ?? null,
      walletUri: link ? (result.wallet_uri_base ?? null) : null,
      walletPackage: seeker?.packageName ?? link?.packageName ?? only?.packageName ?? null,
    };
    return { authorization, info };
  }, config);
}

/**
 * Wallet menandatangani lalu mengirim transaksi. Mengembalikan signature (base58).
 *
 * Izin diminta ulang dengan auth token tersimpan (wallet biasanya tidak bertanya lagi). Akun yang
 * menandatangani wajib fee payer transaksi (akun yang login): kalau wallet menjawab dengan akun lain,
 * transaksi tidak dikirim dan izin tersimpan tidak diubah, supaya akun di Tapdrop tidak berganti
 * diam-diam. `minContextSlot` wajib diisi: tanpa itu Phantom terbuka tapi layar persetujuannya tidak
 * pernah muncul (solana-mobile/mobile-wallet-adapter#1146).
 */
export async function signAndSend(
  { store, chain, identity }: WalletContext,
  info: WalletInfo | null,
  tx: VersionedTransaction,
  minContextSlot: number,
): Promise<string> {
  const expected = tx.message.staticAccountKeys[0];
  const authToken = store.$authToken.get();
  return transact(async (wallet) => {
    await authorizeAs(wallet, { store, chain, identity }, authToken, expected);
    const [signature] = await wallet.signAndSendTransactions({ transactions: [tx], minContextSlot });
    return signature;
  }, associationFor(info));
}

/** Wallet menandatangani teks (bukan transaksi, tidak ada dana yang bergerak). Mengembalikan 64 byte. */
export async function signText(
  { store, chain, identity }: WalletContext,
  info: WalletInfo | null,
  expected: PublicKey,
  message: string,
): Promise<Uint8Array> {
  const authToken = store.$authToken.get();
  return transact(async (wallet) => {
    const address = await authorizeAs(wallet, { store, chain, identity }, authToken, expected);
    const [signed] = await wallet.signMessages({ addresses: [address], payloads: [Buffer.from(message, 'utf8')] });
    // Wallet mengembalikan pesan + tanda tangan (atau tanda tangannya saja): 64 byte terakhir.
    return signed.slice(-64);
  }, associationFor(info));
}

/** Minta izin dengan auth token tersimpan dan pastikan akunnya `expected`. Mengembalikan alamat (base64). */
async function authorizeAs(
  wallet: Web3MobileWallet,
  { store, chain, identity }: WalletContext,
  authToken: string | undefined,
  expected: PublicKey,
) {
  let result: AuthorizationResult | null = null;
  if (authToken) {
    try {
      result = await wallet.authorize({ chain, identity, auth_token: authToken });
    } catch (e) {
      // Token lama ditolak (mis. izin dicabut di wallet): minta izin baru sekali.
      if ((e as { code?: unknown })?.code !== AUTHORIZATION_FAILED) throw e;
    }
  }
  result ??= await wallet.authorize({ chain, identity });
  const authorization = toAuthorization(result, expected);
  const signer = authorization.selectedAccount.address;
  if (!signer.equals(expected)) {
    throw new Error(
      `The active wallet account (${short(signer)}) doesn’t match the one in Tapdrop (${short(expected)}). ` +
        'Switch accounts in your wallet, or log out and connect again.',
    );
  }
  // Token baru dari wallet. Jangan hidupkan lagi sesi yang sudah logout selama wallet terbuka.
  if (authToken && store.$authToken.get() === authToken) await store.persist(authorization);
  return authorization.selectedAccount.addressBase64;
}
