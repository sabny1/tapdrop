import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** Wallet Mobile Wallet Adapter yang terpasang di HP. */
export type InstalledWallet = { packageName: string; label: string };

type WalletDetectNative = {
  getMwaWallets(): InstalledWallet[];
  resolveWalletLink(baseUri: string): InstalledWallet | null;
};

// Opsional: build lama tanpa modul ini (atau iOS) tetap jalan, hasilnya "tidak diketahui" (null).
const native = Platform.OS === 'android' ? requireOptionalNativeModule<WalletDetectNative>('WalletDetect') : null;

/** Semua wallet MWA yang terpasang, atau null kalau tidak bisa dicek. Tidak membuka app apa pun. */
export function getMwaWallets(): InstalledWallet[] | null {
  if (!native) return null;
  try {
    return native.getMwaWallets();
  } catch {
    return null;
  }
}

/**
 * Wallet yang akan dibuka Android untuk App Link MWA `baseUri` (mis. https://connect.solanamobile.com),
 * atau null kalau link itu akan jatuh ke browser / bukan ke wallet MWA, atau tidak bisa dicek.
 */
export function resolveWalletLink(baseUri: string): InstalledWallet | null {
  if (!native) return null;
  try {
    return native.resolveWalletLink(baseUri);
  } catch {
    return null;
  }
}
