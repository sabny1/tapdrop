// Config plugin: build release Android tanpa R8 (minify).
//
// Template Expo SDK 58 menulis android.enableMinifyInReleaseBuilds=true ke gradle.properties. Tanpa R8 tidak
// ada lagi tahap minifyReleaseWithR8, yang di build EAS 68edb284 jalan bareng kompilasi C++ dan ikut
// menghabiskan RAM worker (lihat plugins/withNativeBuildLimit.js). APK sedikit lebih besar; isinya didominasi .so.
// Catatan: ini sempat dikira penyebab layar tab kosong setelah kembali dari Assets, tapi APK 7543bca5 (tanpa R8)
// masih kena. Bug itu tetap khusus build native release (dev build dengan JS produksi tidak kena).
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
