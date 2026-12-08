import { useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

/**
 * Catatan pembayaran di HP ini, per signature transaksi: nama toko (label tagihan), note tagihan (message,
 * mis. "Coffee Latte"), dan token yang dipakai bayar. Semuanya tidak ada di blockchain, jadi dicatat saat
 * pembayaran terjadi di Tapdrop lalu ditampilkan di tab History. Isinya cuma teks itu, tanpa alamat atau
 * saldo, jadi cukup AsyncStorage.
 */
export type PaymentNote = { label?: string; message?: string; paidWith?: string; at: number };
/** Yang dicatat layar Pay dan Receive untuk satu pembayaran. */
export type PaymentNoteInput = { label?: string; message?: string; paidWith?: string };

export const NOTES_KEY = 'tapdrop.history-notes.v1';
/** Catatan terbaru yang disimpan; yang lebih lama dibuang (riwayat tetap ada, cuma tanpa nama toko). */
export const MAX_NOTES = 500;
// Label datang dari stiker NFC, yang isinya bebas: dipotong supaya satu stiker tidak bisa memenuhi
// penyimpanan app (AsyncStorage Android dibatasi 6 MB).
const MAX_LABEL = 80;
const MAX_MESSAGE = 80;
const MAX_SYMBOL = 16;

const NOTES_QUERY_KEY = ['history-notes'] as const;
const NO_NOTES: Record<string, PaymentNote> = {};

/** Teks yang dirapikan dan dipotong per karakter (emoji tidak terbelah); undefined kalau kosong. */
function clean(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return Array.from(value.trim()).slice(0, max).join('').trim() || undefined;
}

/** Semua catatan. Isi yang rusak atau penyimpanan yang tidak bisa dibaca = belum ada catatan. */
export async function loadNotes(): Promise<Record<string, PaymentNote>> {
  try {
    const raw = await AsyncStorage.getItem(NOTES_KEY);
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const notes: Record<string, PaymentNote> = {};
    for (const [signature, value] of Object.entries(saved as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const note = value as Record<string, unknown>;
      const label = clean(note.label, MAX_LABEL);
      const message = clean(note.message, MAX_MESSAGE);
      const paidWith = clean(note.paidWith, MAX_SYMBOL);
      if (!label && !message && !paidWith) continue;
      notes[signature] = { label, message, paidWith, at: typeof note.at === 'number' ? note.at : 0 };
    }
    return notes;
  } catch {
    return {};
  }
}

// Penulisan dijalankan satu per satu: dua pembayaran yang dicatat bersamaan tidak saling menimpa.
let writing: Promise<void> = Promise.resolve();

/**
 * Ingat nama toko, note tagihan dan/atau token pembayar untuk transaksi `signature`. Tidak pernah melempar:
 * catatan yang gagal disimpan tidak boleh mengganggu pembayaran yang sudah berhasil.
 */
export function rememberPayment(signature: string, note: PaymentNoteInput): Promise<void> {
  const label = clean(note.label, MAX_LABEL);
  const message = clean(note.message, MAX_MESSAGE);
  const paidWith = clean(note.paidWith, MAX_SYMBOL);
  if (!label && !message && !paidWith) return writing;
  writing = writing
    .then(async () => {
      const notes = await loadNotes();
      const previous = notes[signature];
      notes[signature] = {
        label: label ?? previous?.label,
        message: message ?? previous?.message,
        paidWith: paidWith ?? previous?.paidWith,
        at: Date.now(),
      };
      const newest = Object.entries(notes)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, MAX_NOTES);
      await AsyncStorage.setItem(NOTES_KEY, JSON.stringify(Object.fromEntries(newest)));
    })
    .catch((e) => {
      if (__DEV__) console.warn('[Tapdrop] payment note not saved:', e);
    });
  return writing;
}

/** Catatan pembayaran untuk tab History; kosong selama belum dimuat. */
export function useHistoryNotes(): Record<string, PaymentNote> {
  const { data } = useQuery({
    queryKey: NOTES_QUERY_KEY,
    queryFn: loadNotes,
    // Catatan hanya berubah lewat useRecordPayment, yang memuat ulang sendiri.
    staleTime: Infinity,
  });
  return data ?? NO_NOTES;
}

/**
 * Dipanggil layar Pay dan Receive setelah pembayaran berhasil: simpan catatannya, lalu muat ulang catatan dan
 * riwayat supaya pembayaran itu langsung muncul di tab History.
 */
export function useRecordPayment() {
  const client = useQueryClient();
  return useCallback(
    async (signature: string, note: PaymentNoteInput) => {
      await rememberPayment(signature, note);
      await Promise.all([
        client.invalidateQueries({ queryKey: NOTES_QUERY_KEY }),
        client.invalidateQueries({ queryKey: ['history'] }),
      ]);
    },
    [client],
  );
}
