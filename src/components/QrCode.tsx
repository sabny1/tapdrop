import React, { useMemo } from 'react';
import { View } from 'react-native';
import { Canvas, Path } from '@shopify/react-native-skia';
import createQr from 'qrcode-generator';

/** Jarak putih di sekeliling kode: pemindai butuh tepi kosong untuk menemukannya. */
const QUIET_ZONE = 14;

/** Link tagihan sebagai QR: hitam di atas putih supaya terbaca semua kamera. */
export function QrCode({ value, size }: { value: string; size: number }) {
  const path = useMemo(() => {
    const qr = createQr(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const cell = size / count;
    let d = '';
    // Kotak gelap yang berderet digambar sekaligus, supaya tidak ada garis halus di antaranya.
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (!qr.isDark(row, col)) continue;
        let end = col + 1;
        while (end < count && qr.isDark(row, end)) end++;
        d += `M${col * cell} ${row * cell}H${end * cell}V${(row + 1) * cell}H${col * cell}Z`;
        col = end;
      }
    }
    return d;
  }, [value, size]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR code of this payment"
      style={{ backgroundColor: '#FFFFFF', padding: QUIET_ZONE, borderRadius: 18 }}
    >
      <Canvas style={{ width: size, height: size }}>
        <Path path={path} color="#000000" antiAlias={false} />
      </Canvas>
    </View>
  );
}
