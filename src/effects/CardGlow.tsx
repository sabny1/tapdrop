import React, { memo, useContext, useState } from 'react';
import { PixelRatio } from 'react-native';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';
import { CARD_GLOW_SKSL, cardGlowUniforms } from './cardGlowShader';
import { ContentHiddenContext, useEffectTime } from './EffectClock';

const effect = Skia.RuntimeEffect.Make(CARD_GLOW_SKSL);

/**
 * Lapisan glow di atas latar kartu (di bawah isinya): cahaya ungu dan cyan yang terus berputar
 * mengelilingi tepi, plus border yang menyala di dekatnya. Ukurannya = border box kartu, jadi
 * digeser sebesar tebal border supaya menutupi border juga.
 * memo: kartu ikut re-render setiap layar re-render (mis. tiap tombol keypad); tanpa memo, Skia
 * merekam ulang scene dan menggambar ulang kanvas di luar jadwal jam.
 */
export const CardGlow = memo(function CardGlow(props: { width: number; height: number; radius: number; border?: number }) {
  const { width, height, radius } = props;
  const border = props.border ?? 1;
  const [phase] = useState(() => Math.random());
  const ambient = useEffectTime('ambient');
  // Kartu sedang tidak terlihat (tertutup intro, atau tab-nya tidak dibuka): glow berhenti.
  const hidden = useContext(ContentHiddenContext);
  const dpr = PixelRatio.get();
  // Angka primitif: selama tersembunyi nilainya tetap 0 dan shared value yang tidak berubah tidak
  // memicu apa-apa, jadi uniform tidak dihitung dan kanvas tidak digambar ulang.
  const t = useDerivedValue(() => (hidden.get() ? 0 : ambient.get()));
  const uniforms = useDerivedValue(() => cardGlowUniforms(t.value, width, height, radius, phase, dpr));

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
});
