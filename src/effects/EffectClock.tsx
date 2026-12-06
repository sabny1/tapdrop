import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import {
  makeMutable,
  useFrameCallback,
  useSharedValue,
  type DerivedValue,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';

/**
 * Satu jam animasi (detik, di UI thread) untuk semua efek Skia yang terus bergerak: latar portal
 * dan glow kartu. Kanvas Skia digambar ulang setiap kali jam yang dibacanya berubah, jadi:
 * - `ambient` diperbarui 15x per detik: busur portal dan glow kartu bergerak sangat pelan (tiap
 *   langkah cuma bergeser beberapa dp pada cahaya selebar ratusan dp), jadi 15 fps tidak terlihat
 *   patah, tapi bebannya separuh dari 30 fps (UI thread, RenderThread, dan GPU).
 * - `smooth` diperbarui 60x per detik, untuk gerak cepat seperti cincin portal yang berpindah.
 * Keduanya dari akumulator yang sama, jadi semua kanvas digambar ulang pada vsync yang sama (bukan
 * tersebar), dan layar 90/120 Hz tidak menggambar shader tiap 8 ms.
 * - Jam berhenti saat app di background dan lanjut dari detik yang sama saat dibuka lagi.
 */
type Clocks = { ambient: SharedValue<number>; smooth: SharedValue<number> };
export type EffectRate = keyof Clocks;

const ClockContext = createContext<Clocks | null>(null);

/**
 * true kalau isi layar sedang tidak terlihat: masih tertutup intro, atau tab-nya sedang tidak
 * tampil (tab yang pernah dibuka tetap terpasang, cuma disembunyikan). Animasi yang terus berjalan
 * (glow kartu, gelombang lingkaran tap) berhenti selama itu supaya tidak membebani HP.
 * Berupa shared value (bukan boolean React) supaya pindah tab tidak me-render ulang pemakainya:
 * glow kartu cukup berhenti/jalan lagi di UI thread.
 */
export const ContentHiddenContext = createContext<DerivedValue<boolean>>(makeMutable(false));

// Toleransi 2 ms supaya 15 fps tetap tiap 8 frame di layar 120 Hz (6 di 90 Hz, 4 di 60 Hz), bukan
// meleset satu frame karena jeda antar-frame yang sedikit kurang; 60 fps tiap 2 frame di 120 Hz.
const STEP_AMBIENT = 1 / 15 - 0.002;
const STEP_SMOOTH = 1 / 60 - 0.002;

export function EffectClockProvider({ children }: { children: React.ReactNode }) {
  const total = useSharedValue(0);
  const ambient = useSharedValue(0);
  const smooth = useSharedValue(0);

  // useCallback: re-render tidak mendaftar ulang frame callback (fase jam tetap). get()/set() sama
  // persis dengan `.value`, tapi itu bentuk yang dikenali React Compiler (lint react-hooks/immutability).
  const tick = useCallback(
    (info: FrameInfo) => {
      'worklet';
      // Batasi lompatan (mis. setelah frame tersendat) supaya animasi tidak melompat jauh.
      const now = total.get() + Math.min(info.timeSincePreviousFrame ?? 0, 100) / 1000;
      total.set(now);
      if (now - smooth.get() >= STEP_SMOOTH) smooth.set(now);
      if (now - ambient.get() >= STEP_AMBIENT) ambient.set(now);
    },
    [total, ambient, smooth],
  );
  const frame = useFrameCallback(tick, false);

  useEffect(() => {
    const sync = () => frame.setActive(AppState.currentState === 'active');
    sync();
    const sub = AppState.addEventListener('change', sync);
    return () => {
      sub.remove();
      frame.setActive(false);
    };
  }, [frame]);

  const clocks = useMemo(() => ({ ambient, smooth }), [ambient, smooth]);
  return <ClockContext.Provider value={clocks}>{children}</ClockContext.Provider>;
}

/** Jam efek bersama ('ambient' 15 fps, 'smooth' 60 fps); harus di dalam <EffectClockProvider>. */
export function useEffectTime(rate: EffectRate = 'ambient') {
  const clocks = useContext(ClockContext);
  if (!clocks) throw new Error('useEffectTime harus dipakai di dalam <EffectClockProvider>');
  return clocks[rate];
}
