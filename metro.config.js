// Dari template Solana Mobile (expo-web3js-wallet).
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Semua nilai EXPO_PUBLIC_* (dari .env atau eas.json, sudah dimuat Expo CLI sebelum file ini
// dibaca) ikut masuk ke app dan bisa dibaca siapa saja. API key tempatnya di proxy (folder proxy/).
// Nama yang mirip rahasia tapi nilainya publik (alamat, mint) didaftarkan persis di PUBLIC_NAMES.
const PUBLIC_NAMES = new Set([]);

/**
 * Nilai yang membawa key: parameter api-key=, atau URL RPC dengan query string / token panjang di path
 * (Helius, Alchemy, QuickNode, ...). RPC publik seperti https://api.mainnet-beta.solana.com tidak punya
 * keduanya.
 */
function carriesKey(name, value) {
  if (/api[-_]?key=/i.test(value)) return true;
  if (!/RPC_URL$/.test(name)) return false;
  try {
    const url = new URL(value);
    return url.search !== '' || url.pathname.split('/').some((part) => /^[A-Za-z0-9_-]{20,}$/.test(part));
  } catch {
    return false;
  }
}

for (const [name, value] of Object.entries(process.env)) {
  if (!name.startsWith('EXPO_PUBLIC_') || !value || PUBLIC_NAMES.has(name)) continue;
  if (/KEY|SECRET|TOKEN|PASSWORD/i.test(name)) {
    throw new Error(
      `${name} would be bundled into the app. Remove it from .env / eas.json and keep the key in the ` +
        'Tapdrop proxy instead (see proxy/wrangler.jsonc). If the value is public (an address or a ' +
        'mint), add its exact name to PUBLIC_NAMES in metro.config.js.',
    );
  }
  if (carriesKey(name, value)) {
    throw new Error(
      `${name} looks like it carries an API key, which would be bundled into the app. Use a public ` +
        'URL (for an RPC, e.g. https://api.mainnet-beta.solana.com), or keep the key in a server-side proxy.',
    );
  }
}

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Cache transform per project: cache Metro bersama di mesin ini bisa menyajikan hasil transform
// basi dari project lain.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
];

module.exports = config;
