// Config plugin: build Android di Windows tanpa "long paths".
//
// Expo menyetel CMAKE_OBJECT_PATH_MAX=1024 untuk semua modul native. Di Windows tanpa long paths
// (dan dengan Ninja bawaan CMake 3.22.1), object file codegen react-native-reanimated jadi
// ~290 karakter, lewat batas 260, dan build gagal: "ninja: error: mkdir(...): No such file or
// directory". Nilai 0 mematikan setelan itu, jadi CMake memakai batasnya sendiri (250 di Windows,
// 1000 di macOS/Linux) dan memendekkan path yang kepanjangan dengan hash. Di luar Windows hasilnya
// praktis sama dengan bawaan Expo.
//
// Alternatif resmi: nyalakan long paths di Windows + set `android.cmakeVersion` ke CMake yang lebih
// baru (Ninja-nya mendukung long paths), lalu hapus plugin ini.
const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'expo.android.cmakeObjectPathMax';

module.exports = function withCmakeObjectPathMax(config) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key === KEY));
    cfg.modResults.push({ type: 'property', key: KEY, value: '0' });
    return cfg;
  });
};
