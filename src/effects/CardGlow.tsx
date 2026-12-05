import React, { useState } from 'react';
import { PixelRatio } from 'react-native';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';
import { CARD_GLOW_SKSL, cardGlowUniforms } from './cardGlowShader';
import { useEffectClock } from './useEffectClock';

const effect = Skia.RuntimeEffect.Make(CARD_GLOW_SKSL);

/**
 * Lapisan glow di atas latar kartu (di bawah isinya): cahaya ungu dan cyan yang terus berputar
 * mengelilingi tepi, plus border yang menyala di dekatnya. Ukurannya = border box kartu, jadi
 * digeser sebesar tebal border supaya menutupi border juga.
 */
export function CardGlow(props: { width: number; height: number; radius: number; border?: number }) {
  const { width, height, radius } = props;
  const border = props.border ?? 1;
  const [phase] = useState(() => Math.random());
  const time = useEffectClock();
  const dpr = PixelRatio.get();
  const uniforms = useDerivedValue(() => cardGlowUniforms(time.value, width, height, radius, phase, dpr));

  if (!effect) return null;
  return (
    <Canvas
      pointerEvents="none"
      style={{ position: 'absolute', left: -border, top: -border, width, height }}
    >
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
