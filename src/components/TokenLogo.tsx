import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { Avatar, colors } from '../ui';

/** Warna yang selalu sama untuk teks yang sama (huruf cadangan logo). */
function hueOf(text: string) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `hsl(${Math.abs(hash) % 360}, 45%, 34%)`;
}

/**
 * Logo koin dari CoinGecko. Tanpa logo, atau gambarnya gagal dimuat (mis. SVG yang tidak didukung
 * Image di Android): lingkaran berisi huruf depan simbolnya.
 */
export function TokenLogo({ uri, symbol, size = 40 }: { uri: string | null; symbol: string; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!uri || failed === uri) return <Avatar label={symbol} size={size} color={hueOf(symbol)} />;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: colors.surfaceStrong,
      }}
    >
      <Image
        source={{ uri }}
        onError={() => setFailed(uri)}
        resizeMode="cover"
        style={{ width: size, height: size }}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
