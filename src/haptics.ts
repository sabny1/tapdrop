import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// Getaran halus untuk interaksi UI. Di Android pakai haptic bawaan sistem (performHapticFeedback):
// lebih halus dari Vibrator dan tidak butuh izin VIBRATE. Gagal = diam saja, getaran hanya bonus.

/** Versi API Android (0 di platform lain). Jenis haptic yang lebih baru dipakai kalau tersedia. */
const ANDROID_API = Platform.OS === 'android' && typeof Platform.Version === 'number' ? Platform.Version : 0;

/** Ketukan kecil, mis. pindah tab. */
export function tick() {
  const done = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(
        // Segment_Tick baru ada di Android 14; versi lama ditolak sistem, jadi pakai Clock_Tick.
        ANDROID_API >= 34 ? Haptics.AndroidHaptics.Segment_Tick : Haptics.AndroidHaptics.Clock_Tick,
      )
    : Haptics.selectionAsync();
  done.catch(() => {});
}

/** Konfirmasi berhasil, mis. alamat tersalin atau login berhasil. */
export function confirm() {
  const done = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(
        // Confirm baru ada di Android 11.
        ANDROID_API >= 30 ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Context_Click,
      )
    : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  done.catch(() => {});
}
