import React from 'react';
import { PixelRatio } from 'react-native';
import { Canvas, Fill, ImageShader, Shader, Skia, type SkImage } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { GLASS_END, GLASS_SKSL, glassUniforms } from './glassShader';

/** null kalau shader gagal di-compile; layar intro lalu memakai animasi cadangan. */
export const glassEffect = Skia.RuntimeEffect.Make(GLASS_SKSL);

/** Tile kaca selebar size / 1.75, di tengah kanvas persegi (sisanya untuk halo dan riak). */
export const GLASS_TILE_RATIO = 1 / 1.75;

/**
 * Logo Tapdrop muncul lewat tetes kaca (lihat src/effects/glassShader.ts).
 * @param time detik sejak animasi dimulai (UI thread)
 * @param sdf assets/logo-sdf.png yang sudah dimuat
 */
export function GlassReveal(props: { size: number; time: SharedValue<number>; sdf: SkImage }) {
  const { size, time, sdf } = props;
  const dpr = PixelRatio.get();
  const tile = size * GLASS_TILE_RATIO;
  const uniforms = useDerivedValue(() => glassUniforms(Math.min(time.value, GLASS_END), size, tile, dpr));

  if (!glassEffect) return null;
  return (
    <Canvas pointerEvents="none" style={{ width: size, height: size }}>
      <Fill>
        <Shader source={glassEffect} uniforms={uniforms}>
          <ImageShader image={sdf} tx="clamp" ty="clamp" />
        </Shader>
      </Fill>
    </Canvas>
  );
}
