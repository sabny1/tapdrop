// Config plugin: build release Android tanpa R8 (minify).
//
// Template Expo SDK 58 menulis android.enableMinifyInReleaseBuilds=true ke gradle.properties. APK EAS
// cc4d5b83 (2026-12-09), build pertama dengan R8, rusak: setelah membuka Assets dari Profile lalu kembali,
// seluruh layar tab (header, isi, tab bar) tidak tergambar lagi, cuma latar portal. View-nya masih ada di
// hierarki dengan posisi benar, jadi ada yang tak terlihat, bukan hilang. Dev build native yang sama dengan
// JS mode produksi (`expo start --no-dev --minify`) tidak kena, jadi penyebabnya di build native release,
// dan R8 yang baru dinyalakan di situ. Tanpa R8 juga tidak ada lagi tahap minifyReleaseWithR8 yang memakan
// RAM worker EAS (lihat plugins/withNativeBuildLimit.js). APK sedikit lebih besar; isinya didominasi .so.
const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'android.enableMinifyInReleaseBuilds';

module.exports = function withoutReleaseMinify(config) {
  return withGradleProperties(config, (cfg) => {
    // Ganti di tempat supaya komentar template di atasnya tetap nempel.
    const i = cfg.modResults.findIndex((item) => item.type === 'property' && item.key === KEY);
    if (i >= 0) cfg.modResults[i] = { type: 'property', key: KEY, value: 'false' };
    else cfg.modResults.push({ type: 'property', key: KEY, value: 'false' });
    return cfg;
  });
};
