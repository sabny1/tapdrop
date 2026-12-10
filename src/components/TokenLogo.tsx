import React, { useEffect, useMemo, useState } from 'react';
import { Image, PixelRatio, View } from 'react-native';
import { ImageFormat, Skia } from '@shopify/react-native-skia';
import { acceptSvgText, bundledLogoFor, isSvgUrl } from '../assetLogos';
import { Avatar, colors } from '../ui';

/** Warna yang selalu sama untuk teks yang sama (huruf cadangan logo). */
function hueOf(text: string) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `hsl(${Math.abs(hash) % 360}, 45%, 34%)`;
}

/* ---------- SVG -> PNG kecil (data URI), digambar sekali lalu dipakai ulang ---------- */

const rendered = new Map<string, string | null>();
const RENDERED_MAX = 80;

/**
 * Menggambar SVG ke bitmap `px` x `px` lewat Skia (raster CPU, tanpa konteks GPU) dan mengembalikannya
 * sebagai data URI PNG. Ditampilkan dengan <Image> biasa: tidak ada TextureView per ikon, jadi tidak
 * berkedip dan murah untuk daftar panjang.
 */
function renderSvg(xml: string, px: number): string | null {
  const key = `${px}:${xml.length}:${xml.slice(-40)}:${xml.slice(0, 120)}`;
  if (rendered.has(key)) return rendered.get(key) ?? null;
  let uri: string | null = null;
  try {
    const svg = Skia.SVG.MakeFromString(xml);
    const surface = svg ? Skia.Surface.Make(px, px) : null;
    if (svg && surface) {
      surface.getCanvas().drawSvg(svg, px, px);
      surface.flush();
      uri = `data:image/png;base64,${surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100)}`;
    }
  } catch {
    uri = null;
  }
  if (rendered.size >= RENDERED_MAX) rendered.delete(rendered.keys().next().value as string);
  rendered.set(key, uri);
  return uri;
}

/* ---------- SVG dari CoinGecko (Image bawaan Android tidak bisa menampilkan SVG) ---------- */

const remote = new Map<string, Promise<string | null>>();
const FETCH_TIMEOUT_MS = 8000;

function fetchSvg(url: string): Promise<string | null> {
  let p = remote.get(url);
  if (!p) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    p = fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.text() : null))
      .then(acceptSvgText)
      .catch(() => null)
      .finally(() => clearTimeout(timer));
    remote.set(url, p);
  }
  return p;
}

function SvgImage({ uri, size }: { uri: string; size: number }) {
  return (
    <Image
      source={{ uri }}
      resizeMode="contain"
      style={{ width: size, height: size, borderRadius: size / 2 }}
      accessibilityIgnoresInvertColors
    />
  );
}

/**
 * Logo koin. USDC dan SOL memakai logo SVG bawaan. Selain itu logo dari CoinGecko: SVG diambil dan
 * digambar lewat Skia, gambar lain lewat <Image>. Tanpa logo, atau gambarnya gagal dimuat dan bukan SVG:
 * lingkaran berisi huruf depan simbolnya.
 */
export function TokenLogo({
  uri,
  symbol,
  size = 40,
  fallbackColor,
  svg,
}: {
  uri: string | null;
  symbol: string;
  size?: number;
  fallbackColor?: string;
  /** Logo SVG yang diberikan pemakainya, didahulukan dari logo bawaan simbolnya. */
  svg?: string;
}) {
  const px = Math.round(size * PixelRatio.get());
  const bundled = useMemo(() => {
    const xml = svg ?? bundledLogoFor(symbol);
    return xml ? renderSvg(xml, px) : null;
  }, [svg, symbol, px]);

  const [failed, setFailed] = useState<string | null>(null);
  // Logo SVG dari jaringan: dicoba langsung kalau URL-nya .svg, atau setelah <Image> gagal memuat.
  const wantsSvg = !bundled && !!uri && (isSvgUrl(uri) || failed === uri);
  // Hasil disimpan bersama URL-nya: kalau `uri` berganti, hasil lama otomatis tidak dipakai.
  const [remote, setRemote] = useState<{ uri: string; image: string } | null>(null);
  useEffect(() => {
    if (!wantsSvg || !uri) return;
    let alive = true;
    fetchSvg(uri).then((xml) => {
      const image = xml ? renderSvg(xml, px) : null;
      if (alive && image) setRemote({ uri, image });
    });
    return () => {
      alive = false;
    };
  }, [wantsSvg, uri, px]);
  const remoteUri = wantsSvg && remote?.uri === uri ? remote.image : null;

  if (bundled) return <SvgImage uri={bundled} size={size} />;
  if (remoteUri) {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: colors.surfaceStrong }}>
        <SvgImage uri={remoteUri} size={size} />
      </View>
    );
  }
  const fallback = <Avatar label={symbol} size={size} color={fallbackColor ?? hueOf(symbol)} />;
  if (!uri || failed === uri || isSvgUrl(uri)) return fallback;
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
