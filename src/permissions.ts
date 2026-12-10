import { Camera } from 'expo-camera';
import { askNotificationPermission } from './notifications';

/**
 * Di akhir pengenalan (sesudah wallet pertama kali tersambung): minta izin kamera (Scan QR) lalu notifikasi (pembayaran masuk / berhasil), satu per
 * satu. Yang sudah diizinkan tidak memunculkan dialog. Ditolak pun tidak apa-apa: Scan QR meminta lagi saat dibuka,
 * dan NFC tidak butuh keduanya.
 */
export async function askPermissions(): Promise<void> {
  try {
    await Camera.requestCameraPermissionsAsync();
  } catch {
    // Diminta lagi saat Scan QR dibuka.
  }
  await askNotificationPermission();
}
