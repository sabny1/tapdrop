// Logo SVG bawaan untuk aset yang selalu tampil (USDC, SOL) dan penyaring SVG dari CoinGecko.
// Modul murni (tanpa React/Skia) supaya bisa dites di Node. Penggambarnya ada di components/SvgLogo.tsx.

/** Semua logo digambar di kotak 100x100, tanpa teks/gambar luar: Skia merender bentuk dasar dan gradien saja. */
const USDC = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
  '<circle cx="50" cy="50" r="50" fill="#2775CA"/>',
  '<g fill="none" stroke="#FFFFFF" stroke-linecap="round">',
  '<path d="M37 18 A34 34 0 0 0 37 82" stroke-width="5"/>',
  '<path d="M63 18 A34 34 0 0 1 63 82" stroke-width="5"/>',
  '<path d="M50 26 V74" stroke-width="4"/>',
  '<path d="M58 38 C58 31 42 31 42 40 C42 49 58 48 58 58 C58 67 42 67 42 60" stroke-width="5"/>',
  '</g>',
  '</svg>',
].join('');

const SOL = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
  '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="20" y1="72" x2="80" y2="28">',
  '<stop offset="0" stop-color="#9945FF"/><stop offset="1" stop-color="#14F195"/>',
  '</linearGradient></defs>',
  '<circle cx="50" cy="50" r="50" fill="#0E0E14"/>',
  '<g fill="url(#g)" stroke="url(#g)" stroke-width="2" stroke-linejoin="round">',
  '<polygon points="28,28 80,28 72,40 20,40"/>',
  '<polygon points="20,44 72,44 80,56 28,56"/>',
  '<polygon points="28,60 80,60 72,72 20,72"/>',
  '</g>',
  '</svg>',
].join('');

const BUNDLED: Record<string, string> = { USDC, SOL };

/** Logo SVG bawaan untuk simbol ini (huruf besar-kecil dan spasi di tepi diabaikan), atau null. */
export function bundledLogoFor(symbol: string): string | null {
  return BUNDLED[symbol.trim().toUpperCase()] ?? null;
}

/** URL https yang path-nya berakhiran .svg (query dan fragmen diabaikan). */
export function isSvgUrl(url: string | null | undefined): boolean {
  return !!url && /^https:\/\/[^?#]+\.svg(?:[?#].*)?$/i.test(url);
}

/** SVG dari jaringan hanya dipakai kalau kecil dan tidak memuat skrip atau konten luar. */
const MAX_SVG_CHARS = 200_000;

/** `text` kalau isinya SVG yang aman dirender, selain itu null. */
export function acceptSvgText(text: string | null | undefined): string | null {
  if (!text || text.length > MAX_SVG_CHARS) return null;
  if (!/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return null;
  if (/<script|<foreignObject|<!ENTITY|<iframe/i.test(text)) return null;
  return text;
}
