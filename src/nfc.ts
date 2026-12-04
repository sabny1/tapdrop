import NfcManager, { Ndef, NfcTech } from 'react-native-nfc-manager';

let started = false;

export async function ensureNfc(): Promise<void> {
  if (!(await NfcManager.isSupported())) throw new Error('HP ini tidak punya NFC.');
  if (!started) {
    await NfcManager.start();
    started = true;
  }
  if (!(await NfcManager.isEnabled())) throw new Error('NFC mati. Nyalakan dulu di Settings.');
}

/** Tunggu HP ditempel ke stiker, lalu kembalikan URI pertama di dalamnya. */
export async function readUriFromTag(): Promise<string> {
  await ensureNfc();
  try {
    await NfcManager.requestTechnology(NfcTech.Ndef);
    const tag = await NfcManager.getTag();
    const records = tag?.ndefMessage ?? [];
    for (const record of records) {
      const isUri =
        record.tnf === Ndef.TNF_WELL_KNOWN && bytesEqual(record.type, Ndef.RTD_BYTES_URI);
      if (isUri) return Ndef.uri.decodePayload(Uint8Array.from(record.payload));
    }
    throw new Error('Stiker ini tidak berisi link.');
  } finally {
    NfcManager.cancelTechnologyRequest().catch(() => {});
  }
}

/** Tulis link Solana Pay ke stiker NFC (mode merchant). */
export async function writeUriToTag(uri: string): Promise<void> {
  await ensureNfc();
  try {
    await NfcManager.requestTechnology(NfcTech.Ndef);
    const bytes = Ndef.encodeMessage([Ndef.uriRecord(uri)]);
    await NfcManager.ndefHandler.writeNdefMessage(bytes);
  } finally {
    NfcManager.cancelTechnologyRequest().catch(() => {});
  }
}

export function cancelNfc() {
  NfcManager.cancelTechnologyRequest().catch(() => {});
}

function bytesEqual(a: number[] | string, b: number[]): boolean {
  const arr = typeof a === 'string' ? Array.from(a, (c) => c.charCodeAt(0)) : a;
  return arr.length === b.length && arr.every((v, i) => v === b[i]);
}
