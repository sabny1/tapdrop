import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';

/** Frame yang datang secepat ini (detik) dianggap lancar (>= 40 fps). */
const SMOOTH_FRAME = 0.025;

export type EffectClockOptions = {
  /** Batas frekuensi pembaruan (default 30). */
  fps?: number;
  /** Detik terakhir animasi: setelah ini jam berhenti. */
  end?: number;
  /**
   * Paling banyak sekian detik ditambahkan per frame (default 0.1). Kecil = frame yang tersendat
   * membuat animasi tertahan sebentar, bukan melompat (bagian animasinya tetap terlihat).
   */
  maxStep?: number;
  /** Jam baru mulai setelah sekian detik sejak `active` (default 0). */
  delay?: number;
  /**
   * Setelah `delay`, jam baru mulai setelah sekian frame lancar berturut-turut (default 0), atau
   * paling lama `settleTimeout` detik kemudian (default 1.5): saat app baru dibuka, frame-frame
   * pertamanya sering tersendat.
   */
  settleFrames?: number;
  settleTimeout?: number;
};

/**
 * Jam animasi sendiri (detik, UI thread) untuk efek yang punya awal dan akhir, seperti intro tetes air:
 * mulai dari 0 saat `active` pertama kali true (atau setelah `delay` dan frame lancar, lihat
 * EffectClockOptions). Efek yang terus berjalan memakai jam bersama di EffectClock.tsx.
 *
 * Nilainya hanya diperbarui `fps` kali per detik (kanvas Skia digambar ulang setiap kali jam
 * berubah), berhenti saat app di background, dan berhenti total setelah mencapai `end`: kanvas
 * yang membacanya tidak digambar ulang lagi dan tetap menampilkan frame terakhirnya.
 * @param active jam hanya berjalan selama ini true
 */
export function useEffectClock(active = true, options: EffectClockOptions = {}) {
  const { fps = 30, end, maxStep = 0.1, delay = 0, settleFrames = 0, settleTimeout = 1.5 } = options;
  const time = useSharedValue(0);
  const total = useSharedValue(0);
  // Sebelum jam mulai: detik yang sudah ditunggu dan jumlah frame lancar berturut-turut.
  const waited = useSharedValue(0);
  const streak = useSharedValue(0);
  const started = useSharedValue(delay <= 0 && settleFrames <= 0);
  // Toleransi 2 ms supaya 30 fps di layar 120 Hz tetap tiap 4 frame, bukan 5.
  const step = Math.max(0, 1 / fps - 0.002);

  // useCallback: re-render tidak mendaftar ulang frame callback. get()/set() sama persis dengan
  // `.value`, tapi itu bentuk yang dikenali React Compiler (lint react-hooks/immutability).
  const tick = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const dt = (info.timeSincePreviousFrame ?? 0) / 1000;
      if (!started.get()) {
        const w = waited.get() + dt;
        waited.set(w);
        const smooth = dt > 0 && dt < SMOOTH_FRAME ? streak.get() + 1 : 0;
        streak.set(smooth);
        if (w >= delay && (smooth >= settleFrames || w >= delay + settleTimeout)) started.set(true);
        return;
      }
      const shown = time.get();
      if (end !== undefined && shown >= end) return;
      // Batasi lompatan (mis. setelah frame tersendat) supaya animasi tidak melompat jauh.
      const elapsed = total.get() + Math.min(dt, maxStep);
      total.set(elapsed);
      const next = end !== undefined ? Math.min(elapsed, end) : elapsed;
      // `next === end`: frame terakhir selalu tepat di `end`.
      if (next - shown >= step || next === end) time.set(next);
    },
    [time, total, waited, streak, started, step, end, maxStep, delay, settleFrames, settleTimeout],
  );
  const frame = useFrameCallback(tick, false);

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
