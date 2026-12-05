import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

/**
 * Jam animasi (detik) yang berjalan di UI thread untuk efek Skia. Berhenti saat app di background
 * supaya tidak menguras baterai, dan lanjut dari detik yang sama saat app dibuka lagi.
 *
 * Nilainya hanya diperbarui `fps` kali per detik: kanvas Skia digambar ulang setiap kali jam
 * berubah, dan layar 90/120 Hz akan menggambar shader layar penuh tiap 8 ms kalau tidak dibatasi.
 * Efek yang bergerak pelan (portal, glow kartu) cukup 30 fps.
 * @param active jam hanya berjalan selama ini true
 * @param fps batas frekuensi pembaruan
 */
export function useEffectClock(active = true, fps = 30) {
  const time = useSharedValue(0);
  const total = useSharedValue(0);
  // Toleransi 2 ms supaya 30 fps di layar 120 Hz tetap tiap 4 frame, bukan 5.
  const step = Math.max(0, 1 / fps - 0.002);
  const frame = useFrameCallback((info) => {
    'worklet';
    // Batasi lompatan (mis. setelah frame tersendat) supaya animasi tidak melompat jauh.
    total.value += Math.min(info.timeSincePreviousFrame ?? 0, 100) / 1000;
    if (total.value - time.value >= step) time.value = total.value;
  }, false);

  useEffect(() => {
    const sync = () => frame.setActive(active && AppState.currentState === 'active');
    sync();
    const sub = AppState.addEventListener('change', sync);
    return () => {
      sub.remove();
      frame.setActive(false);
    };
  }, [active, frame]);

  return time;
}
