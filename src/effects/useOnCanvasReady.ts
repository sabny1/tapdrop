import { useEffect, type RefObject } from 'react';
import type { CanvasRef } from '@shopify/react-native-skia';

/** Bagian SkiaViewApi (global milik react-native-skia) yang dipakai di sini. */
type SkiaViewSize = { size?: (nativeId: number) => { width: number; height: number } };

/**
 * Panggil `onReady` begitu kanvas Skia ini punya permukaan gambar di layar, yaitu saat yang digambar
 * ke kanvas mulai benar-benar tampil. Kanvas yang baru dipasang belum punya permukaan itu: di Android
 * TextureView/SurfaceView-nya baru dibuatkan saat jendela app digambar (setelah splash bawaan ditutup),
 * dan apa pun yang digambar sebelum itu tidak kelihatan. Saat app baru dibuka ini bisa lebih dari
 * satu detik setelah kanvasnya dipasang.
 *
 * Ukuran dari SkiaViewApi.size masih 0 sampai permukaannya ada (react-native-skia 2.x). Kalau fungsi
 * itu tidak ada, kanvas langsung dianggap siap.
 */
export function useOnCanvasReady(ref: RefObject<CanvasRef | null>, onReady?: () => void) {
  useEffect(() => {
    if (!onReady) return;
    const api = (globalThis as { SkiaViewApi?: SkiaViewSize }).SkiaViewApi;
    let frame = requestAnimationFrame(function check() {
      const canvas = ref.current;
      if (!api?.size || (canvas && api.size(canvas.getNativeId()).width > 0)) onReady();
      else frame = requestAnimationFrame(check);
    });
    return () => cancelAnimationFrame(frame);
  }, [ref, onReady]);
}
