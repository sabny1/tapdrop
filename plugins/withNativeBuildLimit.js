// Config plugin: hemat RAM build Android release di worker EAS (4 vCPU, 15,6 GB).
//
// 1. Build C++ (CMake) antar-modul dan R8 (minify) dijalankan paling banyak `maxParallel` sekaligus.
//    Build EAS bfabc51d (2026-12-08) gagal di menit ke-20: Gradle menjalankan build CMake Screens, Worklets,
//    Skia, Reanimated dan expo-modules-core barengan, masing-masing ninja -j6, jadi puluhan clang++ sekaligus.
//    RAM habis dan clang++ Skia dibunuh ("Killed"). Build 68edb284 (CMake sudah berurutan) gagal lagi di menit
//    ke-11: R8 (:app:minifyReleaseWithR8, di JVM Gradle -Xmx4g) jalan bareng kompilasi C++ Skia, lalu daemon
//    Gradle dibunuh kernel. Jadi R8 ikut grup yang sama. Task lain (Kotlin, resource, dex) tetap paralel.
//    Caranya: shared build service Gradle dengan maxParallelUsages, dipakai task "buildCMake*",
//    "externalNativeBuild*" (selain clean) dan "minify*" di semua subproject, lewat android/build.gradle.
// 2. C++ RelWithDebInfo (dipakai build release) dikompilasi tanpa debug info: bawaan "-O2 -g -DNDEBUG" diganti
//    "-O2 -g0 -DNDEBUG". Toolchain NDK legacy (bawaan AGP) selalu menaruh -g di CMAKE_CXX_FLAGS dasar, jadi
//    membuang -g saja tidak cukup; -g0 datang sesudahnya dan di clang opsi -g terakhir yang menang. Debug info
//    bikin clang makan RAM jauh lebih banyak, padahal .so di APK release di-strip. Modul yang menyetel flag
//    ini sendiri tetap menang (argumennya datang belakangan).
// 3. Daemon Kotlin dibatasi `kotlinDaemonHeap` (bawaan 2g). Tanpa ini dia mewarisi -Xmx4g dari GRADLE_OPTS EAS.
const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

const BEGIN = '// @generated begin tapdrop-native-build-limit';
const END = '// @generated end tapdrop-native-build-limit';
const BLOCK = new RegExp(`\\n*${BEGIN}[\\s\\S]*?${END}\\n?`);
const KOTLIN_KEY = 'kotlin.daemon.jvmargs';
const NO_DEBUG_INFO = ['-DCMAKE_C_FLAGS_RELWITHDEBINFO=-O2 -g0 -DNDEBUG', '-DCMAKE_CXX_FLAGS_RELWITHDEBINFO=-O2 -g0 -DNDEBUG'];

function gradleBlock(maxParallel) {
  return [
    BEGIN,
    `// Build C++ antar-modul dan R8 paling banyak ${maxParallel} sekaligus, C++ release tanpa -g`,
    '// (lihat plugins/withNativeBuildLimit.js).',
    'abstract class TapdropNativeBuildLimit implements org.gradle.api.services.BuildService<org.gradle.api.services.BuildServiceParameters.None> {}',
    'def tapdropNativeBuildLimit = gradle.sharedServices.registerIfAbsent("tapdropNativeBuildLimit", TapdropNativeBuildLimit) {',
    `  maxParallelUsages.set(${maxParallel})`,
    '}',
    'subprojects {',
    '  tasks.matching {',
    '    it.name.startsWith("buildCMake") ||',
    '      it.name.startsWith("minify") ||',
    '      (it.name.startsWith("externalNativeBuild") && !it.name.startsWith("externalNativeBuildClean"))',
    '  }.configureEach {',
    '    usesService(tapdropNativeBuildLimit)',
    '  }',
    '}',
    'allprojects { p ->',
    '  p.pluginManager.withPlugin("com.android.base") {',
    '    p.extensions.findByType(com.android.build.api.dsl.CommonExtension)',
    '      ?.defaultConfig?.externalNativeBuild?.cmake?.arguments',
    `      ?.addAll([${NO_DEBUG_INFO.map((arg) => JSON.stringify(arg)).join(', ')}])`,
    '  }',
    '}',
    END,
  ].join('\n');
}

module.exports = function withNativeBuildLimit(config, { maxParallel = 1, kotlinDaemonHeap = '2g' } = {}) {
  if (!Number.isInteger(maxParallel) || maxParallel < 1) {
    throw new Error('withNativeBuildLimit: "maxParallel" harus bilangan bulat >= 1');
  }
  if (typeof kotlinDaemonHeap !== 'string' || !/^\d+[kmg]$/i.test(kotlinDaemonHeap)) {
    throw new Error('withNativeBuildLimit: "kotlinDaemonHeap" harus ukuran heap JVM, misalnya "2g" atau "1536m"');
  }
  config = withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key === KOTLIN_KEY));
    cfg.modResults.push({ type: 'property', key: KOTLIN_KEY, value: `-Xmx${kotlinDaemonHeap}` });
    return cfg;
  });
  return withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withNativeBuildLimit: android/build.gradle harus Groovy, bukan Kotlin DSL');
    }
    // Blok lama (prebuild sebelumnya) dibuang dulu, supaya tidak dobel dan nilai maxParallel baru terpakai.
    const rest = cfg.modResults.contents.replace(BLOCK, '').replace(/\n+$/, '');
    cfg.modResults.contents = `${rest}\n\n${gradleBlock(maxParallel)}\n`;
    return cfg;
  });
};
