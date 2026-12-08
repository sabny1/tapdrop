import { NativeModule, requireOptionalNativeModule, type EventSubscription } from 'expo';
import { Platform } from 'react-native';

type TapTerminalEvents = {
  /** HP lain sudah menerima seluruh tagihan yang ditawarkan (sekali per sentuhan). */
  onRead: () => void;
};

declare class TapTerminalNative extends NativeModule<TapTerminalEvents> {
  isSupported(): boolean;
  isEnabled(): boolean;
  start(uri: string): Promise<void>;
  stop(): Promise<void>;
}

// Opsional: iOS dan build lama tanpa modul ini tetap jalan, hanya tanpa mode HP-ke-HP (stiker tetap bisa).
const native = Platform.OS === 'android' ? requireOptionalNativeModule<TapTerminalNative>('TapTerminal') : null;

/** HP ini bisa jadi "mesin tap": HP pembeli cukup ditempelkan ke HP ini, tanpa stiker NFC. */
export function isTapTerminalSupported(): boolean {
  if (!native) return false;
  try {
    return native.isSupported();
  } catch {
    return false;
  }
}

/** NFC HP ini sedang menyala (false juga kalau tidak bisa dicek). */
export function isTapTerminalNfcOn(): boolean {
  if (!native) return false;
  try {
    return native.isEnabled();
  } catch {
    return false;
  }
}

/**
 * Tawarkan `uri` (link Solana Pay) ke HP yang ditempelkan, sampai stopTapTerminal() dipanggil.
 * Hanya dijawab selagi Tapdrop terbuka di depan. Menggantikan tagihan yang sedang ditawarkan.
 */
export async function startTapTerminal(uri: string): Promise<void> {
  if (!native) throw new Error('Tap to phone isn’t available on this phone.');
  await native.start(uri);
}

/** Berhenti menawarkan tagihan. Aman dipanggil walau tidak sedang menawarkan apa pun. */
export async function stopTapTerminal(): Promise<void> {
  await native?.stop().catch(() => {});
}

/** `listener` dipanggil tiap kali HP lain selesai membaca tagihan. Kembalikan fungsi untuk berhenti. */
export function onTapTerminalRead(listener: () => void): () => void {
  const sub: EventSubscription | undefined = native?.addListener('onRead', listener);
  return () => sub?.remove();
}
