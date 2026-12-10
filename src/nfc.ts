import { AppState, Platform } from 'react-native';
import NfcManager, { Ndef, NfcAdapter, NfcError, NfcEvents, NfcTech } from 'react-native-nfc-manager';

let started = false;

/**
 * Pastikan NFC ada dan menyala. `rebind`: panggil start() lagi walau sudah pernah. Android bisa membuat
 * ulang activity tanpa memulai ulang JS (mis. ukuran font diubah), dan library ikut melepas receiver
 * event StateChanged di bawah; start() memasangnya lagi, kalau library mencatat pelepasan itu (tidak
 * selalu; lihat holdReaderMode). Gagal di situ tidak menghalangi pemakaian NFC.
 */
export async function ensureNfc(rebind = false): Promise<void> {
  if (!(await NfcManager.isSupported())) throw new Error('This phone doesn’t have NFC.');
  if (!started) {
    await NfcManager.start();
    started = true;
    // NFC dimatikan lalu dinyalakan lagi (Android saja): Android membuang reader mode yang terdaftar,
    // jadi pegangan layar Pay didaftarkan ulang, juga untuk scan yang sedang menunggu.
    NfcManager.setEventListener(NfcEvents.StateChanged, (event) => {
      if (event?.state === 'on') retryHold?.(true);
    });
  } else if (rebind) {
    await NfcManager.start().catch(() => {});
  }
  if (!(await NfcManager.isEnabled())) throw new Error('NFC is off. Turn it on in Settings first.');
}

/** Jenis sesi NFC: membaca link (layar Pay) atau menulis stiker (layar Receive). */
export type NfcSessionKind = 'read' | 'write';

/*
 * Sesi NFC berjalan satu per satu. Di Android, library baru benar-benar menutup sesi ±1 detik
 * setelah dibatalkan. Sesi baru yang dimulai sebelum itu ikut tertutup, dan HP berhenti membaca
 * stiker padahal layar masih menunggu. Jadi sesi baru menunggu penutupan sebelumnya selesai.
 */
let session = 0;
/** Jenis sesi terbaru (yang masih berjalan atau yang terakhir selesai). */
let sessionKind: NfcSessionKind | null = null;
let closing: Promise<void> = Promise.resolve();
/** Bagian `closing` dari closeSession saja (pembersihan library ada di sini), tanpa pelepasan pegangan. */
let cancelling: Promise<void> = Promise.resolve();
/**
 * Permintaan tag (requestTechnology) yang belum selesai, paling banyak satu. `done` selesai setelah
 * sesinya (`owner`) menutup diri; `tagged` begitu permintaannya mendapat tag dan pekerjaannya jalan.
 * Bisa milik sesi yang sudah dibatalkan: library menyiapkan permintaan dengan 1-2 panggilan native
 * dulu, dan batal yang datang di sela itu sampai lebih dulu lalu tidak menemukan apa-apa.
 */
type TagRequest = { owner: number; done: Promise<void>; tagged: boolean };
let request: TagRequest | null = null;
/** Pendaftaran reader mode terakhir dari holdReaderMode (selesai, gagal, atau dilewati). */
let holding: Promise<void> = Promise.resolve();
/**
 * Daftarkan lagi reader mode yang sedang dipegang: kalau tadi gagal, atau (force) walau tercatat
 * sudah terdaftar, karena Android membuangnya saat NFC dimatikan. Null kalau tidak dipegang.
 */
let retryHold: ((force?: boolean) => void) | null = null;
/** Jumlah pegangan reader mode yang belum dilepas (layar Pay yang sedang fokus). */
let holds = 0;
/** Selesai begitu `holds` atau `session` berubah, untuk sesi yang menunggu gilirannya di withTag. */
let wake = () => {};
let woken = new Promise<void>((resolve) => (wake = resolve));
function wakeWaiters() {
  const resolve = wake;
  woken = new Promise<void>((next) => (wake = next));
  resolve();
}

/**
 * Tutup sesi di native. Dengan `after`: baru setelah `after` selesai (lihat closeLeftover). `closing`
 * langsung ikut menunggunya, jadi sesi berikutnya tidak meminta tag sebelum itu.
 */
function closeSession(after?: Promise<void>) {
  const cancel = () => NfcManager.cancelTechnologyRequest().catch(() => {});
  const done = after ? after.then(cancel) : cancel();
  closing = Promise.all([closing, done]).then(() => {});
  cancelling = Promise.all([cancelling, done]).then(() => {});
}

/** Tunggu `chain()` selesai, termasuk yang menyusul selama menunggu. False kalau `stop()` lebih dulu true. */
async function settled(chain: () => Promise<void>, stop: () => boolean = () => false): Promise<boolean> {
  for (;;) {
    if (stop()) return false;
    const current = chain();
    await current;
    if (current === chain()) return !stop();
  }
}

/**
 * Tunggu semua penutupan sesi dan pelepasan pegangan selesai: pembatalan yang dimulai saat library
 * masih menunda pembersihannya (±1 detik) ikut mencabut pendaftaran apa pun yang ada saat itu.
 */
function closed(stop?: () => boolean): Promise<boolean> {
  return settled(() => closing, stop);
}

/**
 * Tutup permintaan sesi lama (lihat `request`) setelah batal yang masih jalan selesai. Batal native
 * selagi library masih menunda pembersihannya (±1 detik) membuat pembersihan itu terulang. Pendaftaran
 * yang menunggu penutupan (mis. reader mode Pay) jadi tertahan sampai yang kedua, padahal yang pertama
 * sudah mencabut pendaftaran yang ada: di sela itu tag dibuka app lain. Pelepasan pegangan tidak perlu
 * ditunggu (tidak menyentuh pembersihan library), dan menunggunya memperlama jeda sebelum sesi baru.
 */
async function closeLeftover(leftover: TagRequest): Promise<void> {
  await settled(() => cancelling);
  if (request === leftover) closeSession();
}

/*
 * Android, sisi pembeli: reader mode, bukan foreground dispatch. Selama aktif, HP ini hanya membaca
 * dan tidak ikut menjawab sebagai kartu/tag NFC. Jadi saat ditempel ke HP merchant yang jadi "mesin
 * tap" (HCE, modules/tap-terminal), HP inilah yang membaca HP merchant, bukan sebaliknya. Stiker
 * tetap terbaca seperti biasa. Pengecekan NDEF bawaan Android tetap jalan (tanpa SKIP_NDEF_CHECK).
 */
type SessionOptions = NonNullable<Parameters<typeof NfcManager.requestTechnology>[1]>;
const READER_MODE: SessionOptions = {
  isReaderModeEnabled: true,
  // Hanya A dan B: HP merchant (HCE Type 4) dan stiker NTAG hanya NFC-A (kartu Type 4 kadang B). F (FeliCa)
  // dan V (ISO15693) tidak dipakai, dan tiap teknologi tambahan memperpanjang satu putaran deteksi.
  readerModeFlags: NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B,
};

/** Setelah kembali ke app, NFC dicek tiap RECHECK_MS, paling banyak RECHECK_TRIES kali (±5 detik). */
const RECHECK_MS = 250;
const RECHECK_TRIES = 20;
/**
 * Permintaan sesi lama yang sedang mengerjakan tag, atau yang belum selesai setelah ditutup, ditunggu
 * paling lama LEFTOVER_MS sebelum ditutup (lagi); paling banyak LEFTOVER_TRIES kali.
 */
const LEFTOVER_MS = 250;
const LEFTOVER_TRIES = 8;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Keadaan layar cocok untuk sesi jenis ini. Android: membaca hanya selama layar Pay memegang reader
 * mode, menulis hanya tanpa pegangan itu (sesi tulis memakai foreground dispatch yang didaftarkan
 * library untuknya).
 */
function fits(kind: NfcSessionKind): boolean {
  return Platform.OS !== 'android' || (holds > 0) === (kind === 'read');
}

/**
 * Pegang reader mode selama layar Pay terbuka; kembalikan fungsi untuk melepasnya (Android saja).
 *
 * Kalau reader mode cuma hidup per sesi, library mematikannya ±1 detik setelah stiker terbaca.
 * Android lalu mengulang polling dan membaca lagi stiker atau HP merchant yang masih menempel, dan
 * link solana:-nya dibuka app lain. Selama dipegang di sini, sesi baca memakai pendaftaran ini (lihat
 * withTag), jadi library tidak mendaftar sendiri dan pembatalan sesi tidak mematikannya; tag yang
 * terbaca tanpa sesi menunggu diabaikan. Kecuali pendaftarannya gagal tepat sebelum sesi meminta tag
 * (mis. NFC dimatikan saat itu): library lalu mendaftar sendiri, dan sesi itu mendaftarkan ulang
 * pegangan ini setelah pembersihannya (lihat withTag). Harus dilepas saat layar Pay ditinggalkan:
 * reader mode juga mematikan mode kartu (HCE) HP ini, yang dipakai tab Receive.
 */
export function holdReaderMode(): () => void {
  if (Platform.OS !== 'android') return () => {};
  let released = false;
  let markReleased = () => {};
  const whenReleased = new Promise<false>((resolve) => (markReleased = () => resolve(false)));
  let registered = false;
  // `registered` tidak di-reset sebelum mendaftar ulang: kalau pendaftaran ulang gagal, pelepasan
  // tetap mencabut pendaftaran lama.
  const register = async (force = false) => {
    if (released || (registered && !force)) return;
    // Pendaftaran pertama pegangan ini (layar Pay baru dibuka) sekalian memasang ulang receiver.
    await ensureNfc(!registered);
    // Sesi sebelumnya (mis. menulis stiker) mungkin masih akan melepas pendaftarannya sendiri. Berhenti
    // begitu dilepas, tanpa menunggu itu selesai: sejak dilepas, `closing` ikut menunggu pendaftaran ini
    // sendiri (saling tunggu), dan pelepasannya tertahan. Reader mode lalu tetap hidup di tab Receive,
    // yang butuh mode kartu HP ini.
    if (!(await Promise.race([closed(() => released), whenReleased]))) return;
    await NfcManager.registerTagEvent(READER_MODE);
    registered = true;
  };
  let attempts: Promise<void> = Promise.resolve();
  const attempt = (force = false) => {
    attempts = attempts.then(() => register(force)).catch(() => {});
    holding = attempts;
  };
  // Kembali ke app (panel cepat ditutup, atau dari Settings): NFC mungkin baru dinyalakan lagi, dan
  // reader mode-nya sudah dibuang Android. Event StateChanged (ensureNfc) tidak selalu datang: setelah
  // activity dibuat ulang tanpa memulai ulang app, receiver-nya bisa hilang sampai app ditutup. NFC
  // juga bisa masih menyala ("turning_on") saat panel ditutup, jadi ditunggu sebentar; event berikutnya
  // selama menunggu memperpanjang waktu tunggunya.
  let checking = false;
  let checksLeft = 0;
  const recheck = async () => {
    checksLeft = RECHECK_TRIES;
    if (checking) return;
    checking = true;
    try {
      while (checksLeft > 0 && !released) {
        checksLeft--;
        if (await NfcManager.isEnabled().catch(() => false)) {
          if (!released) attempt(true);
          return;
        }
        await sleep(RECHECK_MS);
      }
    } finally {
      checking = false;
    }
  };
  const subscriptions = [
    AppState.addEventListener('focus', recheck),
    AppState.addEventListener('change', (state) => {
      if (state === 'active') recheck();
    }),
  ];
  holds++;
  attempt();
  retryHold = attempt;
  wakeWaiters();
  return () => {
    if (released) return;
    released = true;
    markReleased();
    for (const subscription of subscriptions) subscription.remove();
    holds--;
    if (retryHold === attempt) retryHold = null;
    const done = attempts.then(async () => {
      if (registered) await NfcManager.unregisterTagEvent().catch(() => {});
    });
    closing = Promise.all([closing, done]).then(() => {});
    wakeWaiters();
  };
}

/**
 * Tunggu HP ditempel ke stiker (atau HP merchant), lalu jalankan `job`. Bisa dibatalkan dengan
 * cancelNfc(). `stale()` di `job`: sesi ini sudah dibatalkan, atau layarnya sudah berganti (lihat fits).
 */
async function withTag<T>(
  kind: NfcSessionKind,
  job: (stale: () => boolean) => Promise<T>,
  options: SessionOptions = {},
): Promise<T> {
  const id = ++session;
  sessionKind = kind;
  wakeWaiters(); // sesi lama yang masih menunggu giliran berhenti
  await ensureNfc();
  // Tab baru sudah bisa disentuh sebelum event fokus/blur-nya datang (±200 ms), jadi sesi menunggu
  // keadaan yang cocok. Kalau tidak, sesi tulis memakai reader mode Pay lalu terlantar saat Pay
  // melepasnya, dan sesi baca mendaftar sendiri lalu ikut mencabut pegangan Pay saat dibersihkan.
  while (!fits(kind)) {
    await woken;
    if (id !== session) throw new NfcError.UserCancel();
  }
  // Sesi baca: pendaftaran reader mode Pay yang sedang jalan (mis. layar Pay baru fokus) diselesaikan
  // dulu sebelum permintaan lama ditutup. Penutupan itu memicu pembersihan library (±1 detik) yang
  // ditunggu pendaftaran tadi, dan selama itu Pay tanpa reader mode: tag bisa dibuka app lain. Pendaftaran
  // yang sudah jadi memang ikut tercabut oleh pembersihan itu, tapi didaftarkan lagi sesudahnya (di bawah).
  if (kind === 'read' && request) {
    await holding;
    if (id !== session) throw new NfcError.UserCancel();
  }
  // Permintaan sesi lama yang masih hidup (lihat `request`) ditutup dulu: kalau tidak, tag berikutnya
  // masuk ke sana, dan Android menolak permintaan sesi ini. Yang sedang mengerjakan tag (mis. menulis
  // stiker) diberi waktu selesai sendiri, begitu juga yang sudah ditutup tapi belum selesai.
  for (let tries = 0; request && tries < LEFTOVER_TRIES; tries++) {
    const leftover = request;
    if (leftover.tagged || tries > 0) await Promise.race([leftover.done, sleep(LEFTOVER_MS)]);
    if (id !== session) throw new NfcError.UserCancel();
    await closeLeftover(leftover);
    if (id !== session) throw new NfcError.UserCancel();
  }
  await closed();
  // Daftarkan lagi reader mode yang dipegang: pendaftarannya mungkin gagal (mis. NFC baru dinyalakan
  // setelah layar Pay dibuka) atau dibuang Android (NFC dimatikan lalu dinyalakan). Tanpa itu sesi ini
  // menunggu tanpa reader mode, dan tag-nya dibuka app lain. Mendaftar ulang dengan setelan yang sama
  // tidak mengulang polling.
  if (kind === 'read') retryHold?.(true);
  await holding;
  // Dibatalkan sebelum sempat mulai menunggu stiker.
  if (id !== session) throw new NfcError.UserCancel();
  let settle = () => {};
  const mine: TagRequest = {
    owner: id,
    done: new Promise<void>((resolve) => (settle = resolve)),
    tagged: false,
  };
  request = mine;
  try {
    await NfcManager.requestTechnology(NfcTech.Ndef, options);
    mine.tagged = true;
    // Dibatalkan saat library masih menyiapkan permintaan ini: permintaannya tetap hidup dan menangkap
    // tag berikutnya. Tag itu tidak dipakai, mis. untuk menulis tagihan yang sudah dibatalkan ke stiker.
    if (id !== session) throw new NfcError.UserCancel();
    return await job(() => id !== session || !fits(kind));
  } finally {
    // Permintaan yang sempat mendapat tag ditutup setelah batal yang masih jalan, dengan alasan yang sama
    // seperti closeLeftover (mis. permintaan tertinggal yang menangkap tag selagi pembersihan library
    // masih tertunda). Yang belum mendapat tag berhenti karena batal atau gagal yang baru saja terjadi:
    // ditutup langsung, supaya pembersihannya selesai bersamaan dengan pembersihan batal itu. Termasuk yang
    // dibatalkan: penolakan "cancelled" juga datang dari native saat activity ditutup (tanpa batal dari
    // sini), dan tanpa penutupan ini tanda pembersihan library tertinggal sampai batal berikutnya, yang
    // lalu mencabut pendaftaran yang ada saat itu (mis. reader mode Pay) tanpa ada yang mendaftar ulang.
    closeSession(mine.tagged ? cancelling : undefined);
    if (request === mine) request = null;
    settle();
    // Pendaftaran yang dibuat library sendiri untuk permintaan ini dicabutnya ±1 detik setelah ditutup.
    // Sesi tulis selalu begitu (foreground dispatch); sesi baca kalau pendaftaran pegangan Pay gagal
    // tepat sebelum permintaannya (mis. NFC dimatikan saat itu). Yang ikut tercabut: reader mode Pay yang
    // terdaftar saat itu (mis. didaftarkan ulang begitu NFC menyala lagi, atau permintaan tulis yang
    // tertinggal baru selesai di layar Pay). Jadi daftarkan lagi sesudahnya: register menunggu pembersihan
    // itu (closed), dan mendaftar ulang dengan setelan yang sama tidak mengulang polling.
    retryHold?.(true);
  }
}

/** Tunggu HP ditempel ke stiker atau HP merchant, lalu kembalikan URI pertama di dalamnya. */
export function readUriFromTag(): Promise<string> {
  return withTag(
    'read',
    async () => {
      const tag = await NfcManager.getTag();
      for (const record of tag?.ndefMessage ?? []) {
        const isUri =
          record.tnf === Ndef.TNF_WELL_KNOWN && bytesEqual(record.type, Ndef.RTD_BYTES_URI);
        if (isUri) return Ndef.uri.decodePayload(Uint8Array.from(record.payload));
      }
      // Termasuk HP merchant yang belum menampilkan tagihan (HP-nya menjawab "tidak ada").
      throw new Error('No payment link here. If it’s a phone, ask the merchant to start the charge first.');
    },
    Platform.OS === 'android' ? READER_MODE : {},
  );
}

/**
 * Tulis link Solana Pay ke stiker NFC (mode merchant). Lewat foreground dispatch, bukan reader mode:
 * mematikan foreground dispatch tidak mengulang polling, jadi stiker yang baru ditulis dan masih
 * menempel tidak dibaca ulang lalu dibuka app lain.
 */
export function writeUriToTag(uri: string): Promise<void> {
  return withTag('write', async (stale) => {
    const bytes = Ndef.encodeMessage([Ndef.uriRecord(uri)]);
    // Dicek dulu, karena kalau gagal di tengah jalan Android cuma memberi error teknis.
    const tag = await NfcManager.getTag();
    if (tag?.isWritable === false) {
      throw new Error('This sticker is locked (read-only) and can’t be written.');
    }
    // Link tagihan sekitar 200 byte: tidak muat di NTAG213 (144 byte), muat di NTAG215/216. Nama toko dan
    // note yang panjang (emoji = 9-12 byte per karakter) bisa membuatnya tidak muat juga di NTAG215 (496 byte).
    if (tag?.maxSize && bytes.length > tag.maxSize) {
      throw new Error(
        `Sticker too small: it holds ${tag.maxSize} bytes, the link needs ${bytes.length}. ` +
          'Use an NTAG215 or NTAG216 sticker, or a shorter store name or note.',
      );
    }
    // Dibatalkan selama getTag, atau layar Pay sudah terbuka (tab Receive tidak sempat dibuka atau
    // ditinggalkan): tagihannya tidak ditulis, mis. menimpa stiker merchant lain yang ditempel di Pay.
    if (stale()) throw new NfcError.UserCancel();
    await NfcManager.ndefHandler.writeNdefMessage(bytes);
  });
}

/**
 * Batalkan sesi NFC yang sedang menunggu stiker (atau masih menunggu gilirannya). Dengan `kind`,
 * hanya kalau sesi terbaru memang jenis itu: tab yang ditinggalkan membatalkan sesinya sendiri tanpa
 * ikut membatalkan sesi yang baru ditekan di tab berikutnya (yang masih menunggu gilirannya).
 *
 * Yang ditutup di native hanya permintaan tag yang masih hidup (lihat `request`), kecuali milik sesi
 * terbaru yang tidak dibatalkan. Batal native tanpa permintaan malah memperpanjang pembersihan library
 * ±1 detik kalau stiker baru saja ditulis. Permintaan sesi yang lebih lama ditutup lewat closeLeftover.
 */
export function cancelNfc(kind?: NfcSessionKind) {
  const current = !kind || sessionKind === kind;
  if (current) {
    session++;
    wakeWaiters();
  }
  const pending = request;
  if (!pending || pending.owner === session) return;
  if (current && pending.owner === session - 1) closeSession();
  else void closeLeftover(pending);
}

/** True kalau error berasal dari sesi NFC yang dibatalkan (mis. tombol Batal), bukan kegagalan. */
export function isNfcCancelled(e: unknown): boolean {
  return e instanceof NfcError.UserCancel;
}

function bytesEqual(a: number[] | string, b: number[]): boolean {
  const arr = typeof a === 'string' ? Array.from(a, (c) => c.charCodeAt(0)) : a;
  return arr.length === b.length && arr.every((v, i) => v === b[i]);
}
