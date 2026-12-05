import NfcManager, { Ndef, NfcError, NfcTech } from 'react-native-nfc-manager';

let started = false;

export async function ensureNfc(): Promise<void> {
  if (!(await NfcManager.isSupported())) throw new Error('This phone doesn’t have NFC.');
  if (!started) {
    await NfcManager.start();
    started = true;
  }
  if (!(await NfcManager.isEnabled())) throw new Error('NFC is off. Turn it on in Settings first.');
}

/*
 * Sesi NFC berjalan satu per satu. Di Android, library baru benar-benar menutup sesi ±1 detik
 * setelah dibatalkan. Sesi baru yang dimulai sebelum itu ikut tertutup, dan HP berhenti membaca
 * stiker padahal layar masih menunggu. Jadi sesi baru menunggu penutupan sebelumnya selesai.
 */
let session = 0;
let closing: Promise<void> = Promise.resolve();

function closeSession() {
  const done = NfcManager.cancelTechnologyRequest().catch(() => {});
  closing = Promise.all([closing, done]).then(() => {});
}

/** Tunggu HP ditempel ke stiker, lalu jalankan `job`. Bisa dibatalkan dengan cancelNfc(). */
async function withTag<T>(job: () => Promise<T>): Promise<T> {
  const id = ++session;
  await ensureNfc();
  await closing;
  // Dibatalkan sebelum sempat mulai menunggu stiker.
  if (id !== session) throw new NfcError.UserCancel();
  try {
    await NfcManager.requestTechnology(NfcTech.Ndef);
    return await job();
  } finally {
    closeSession();
  }
}

/** Tunggu HP ditempel ke stiker, lalu kembalikan URI pertama di dalamnya. */
export function readUriFromTag(): Promise<string> {
  return withTag(async () => {
    const tag = await NfcManager.getTag();
    for (const record of tag?.ndefMessage ?? []) {
      const isUri =
        record.tnf === Ndef.TNF_WELL_KNOWN && bytesEqual(record.type, Ndef.RTD_BYTES_URI);
      if (isUri) return Ndef.uri.decodePayload(Uint8Array.from(record.payload));
    }
    throw new Error('This sticker doesn’t contain a link.');
  });
}

/** Tulis link Solana Pay ke stiker NFC (mode merchant). */
export function writeUriToTag(uri: string): Promise<void> {
  return withTag(async () => {
    const bytes = Ndef.encodeMessage([Ndef.uriRecord(uri)]);
    // Dicek dulu, karena kalau gagal di tengah jalan Android cuma memberi error teknis.
    const tag = await NfcManager.getTag();
    if (tag?.isWritable === false) {
      throw new Error('This sticker is locked (read-only) and can’t be written.');
    }
    // Link tagihan sekitar 200 byte: tidak muat di NTAG213 (144 byte), muat di NTAG215/216.
    if (tag?.maxSize && bytes.length > tag.maxSize) {
      throw new Error(
        `Sticker too small: it holds ${tag.maxSize} bytes, the link needs ${bytes.length}. ` +
          'Use an NTAG215 or NTAG216 sticker.',
      );
    }
    await NfcManager.ndefHandler.writeNdefMessage(bytes);
  });
}

/** Batalkan sesi NFC yang sedang menunggu stiker. */
export function cancelNfc() {
  session++;
  closeSession();
}

/** True kalau error berasal dari sesi NFC yang dibatalkan (mis. tombol Batal), bukan kegagalan. */
export function isNfcCancelled(e: unknown): boolean {
  return e instanceof NfcError.UserCancel;
}

function bytesEqual(a: number[] | string, b: number[]): boolean {
  const arr = typeof a === 'string' ? Array.from(a, (c) => c.charCodeAt(0)) : a;
  return arr.length === b.length && arr.every((v, i) => v === b[i]);
}
