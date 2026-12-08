// Config plugin: build Android cuma untuk ABI yang dipilih (bawaan: arm64-v8a).
//
// Template Expo nulis reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64 ke gradle.properties,
// jadi build rilis ngompilasi C++ (Skia, Reanimated/Worklets, Screens, expo-modules-core, codegen)
// empat kali. Build EAS 2026-12-08 di worker free (4 vCPU, 16 GB) mandek di tahap itu dan
// di-cancel pas kena batas 45 menit. Seeker dan HP Android modern semuanya arm64-v8a; emulator
// x86_64 dengan Android 11+ umumnya bisa jalanin APK arm64 lewat translasi ARM.
// Butuh ABI lain? Tambahin di opsi `abis` plugin ini di app.json, misalnya ["arm64-v8a", "x86_64"].
//
// `npx expo run:android` tetap build ABI HP/emulator yang kesambung: -PreactNativeArchitectures
// dari CLI menang atas gradle.properties.
const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'reactNativeArchitectures';
const KNOWN_ABIS = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];

module.exports = function withAndroidAbis(config, { abis = ['arm64-v8a'] } = {}) {
  if (!Array.isArray(abis) || abis.length === 0 || abis.some((abi) => !KNOWN_ABIS.includes(abi))) {
    throw new Error(`withAndroidAbis: "abis" harus array berisi ${KNOWN_ABIS.join(', ')}`);
  }
  const value = abis.join(',');
  return withGradleProperties(config, (cfg) => {
    // Ganti di tempat biar komentar penjelasan dari template tetap nempel di atasnya.
    const i = cfg.modResults.findIndex((item) => item.type === 'property' && item.key === KEY);
    if (i >= 0) cfg.modResults[i] = { type: 'property', key: KEY, value };
    else cfg.modResults.push({ type: 'property', key: KEY, value });
    return cfg;
  });
};
