import { createContext, useContext, useEffect } from 'react';

export type RefreshFn = () => Promise<unknown>;

/** Diisi App: layar yang sedang tampil mendaftarkan fungsi refresh-nya lewat setter ini. */
export const PullToRefreshContext = createContext<(fn: RefreshFn | null) => void>(() => {});

/**
 * Daftarkan fungsi untuk gestur tarik ke bawah. `null` mematikan gesturnya (mis. saat
 * konfirmasi pembayaran). Refresh hanya memuat ulang data, sesi wallet tidak disentuh.
 */
export function usePullToRefresh(fn: RefreshFn | null) {
  const register = useContext(PullToRefreshContext);
  useEffect(() => {
    register(fn);
    return () => register(null);
  }, [register, fn]);
}
