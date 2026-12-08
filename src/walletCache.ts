import { PublicKey } from '@solana/web3.js';
import type { Account, WalletAuthorization, WalletAuthorizationCache } from '@wallet-ui/react-native-web3js';
import * as SecureStore from 'expo-secure-store';

/**
 * Tempat MobileWalletProvider (template Solana Mobile) menyimpan izin wallet: akun yang terhubung
 * dan auth token-nya. Bawaan template memakai AsyncStorage yang tidak terenkripsi; di sini
 * SecureStore, karena auth token membuat wallet bisa dibuka lagi tanpa bertanya. Token itu bukan
 * kunci: wallet tetap meminta persetujuan untuk setiap transaksi.
 */
const KEY = 'tapdrop.wallet-authorization';

// Alamat disimpan sebagai base58 (PublicKey.toJSON) dan dijadikan PublicKey lagi saat dibaca.
function revive(key: string, value: unknown) {
  return (key === 'address' || key === 'publicKey') && typeof value === 'string' ? new PublicKey(value) : value;
}

// Ikon akun (data URI dari wallet) bisa berukuran beberapa KB dan tidak dipakai, jadi tidak disimpan.
function slim({ address, addressBase64, label, publicKey }: Account): Account {
  return { address, addressBase64, label, publicKey };
}

export const walletAuthorizationCache: WalletAuthorizationCache = {
  async get() {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      return raw ? (JSON.parse(raw, revive) as WalletAuthorization) : undefined;
    } catch {
      // Isi rusak atau penyimpanan tidak bisa dibaca: anggap belum login.
      return undefined;
    }
  },
  async set(auth) {
    if (!auth) return this.clear();
    const value = { ...auth, accounts: auth.accounts.map(slim), selectedAccount: slim(auth.selectedAccount) };
    // Gagal menyimpan tidak membatalkan login: sesi tetap berjalan sampai app ditutup.
    await SecureStore.setItemAsync(KEY, JSON.stringify(value)).catch((e) => {
      if (__DEV__) console.warn('[Tapdrop] wallet authorization not saved:', e);
    });
  },
  async clear() {
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
  },
};
