import { useCallback, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

/**
 * Nama pengguna / toko dan penanda "pengenalan sudah dilihat". Cuma disimpan di HP ini (AsyncStorage),
 * tidak dikirim ke mana pun selain sebagai label di tagihan yang dibuat pengguna sendiri, dan sebagai isian
 * awal nama toko (baru terkirim kalau merchant mendaftarkan tokonya).
 */
const NAME_KEY = 'tapdrop.name.v1';
const ONBOARDED_KEY = 'tapdrop.onboarded.v1';
const HIDE_BALANCE_KEY = 'tapdrop.hidebalance.v1';

/** Dibaca dari penyimpanan HP sekali, lalu dipakai bersama semua layar (juga tanpa internet). */
const FROM_PHONE = { staleTime: Infinity, gcTime: Infinity, networkMode: 'always' } as const;

async function read(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

/** `done` undefined selagi dibaca. */
export function useOnboarding() {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: ['onboarded'],
    queryFn: async () => (await read(ONBOARDED_KEY)) !== null,
    ...FROM_PHONE,
  });
  const finish = useCallback(() => {
    client.setQueryData(['onboarded'], true);
    AsyncStorage.setItem(ONBOARDED_KEY, '1').catch(() => {});
  }, [client]);
  return { done: data, finish };
}

/**
 * Isian nama: `draft` yang sedang diketik, `save` menyimpannya (dipanggil saat selesai mengetik, bukan tiap huruf).
 * `fallback` ditampilkan selama pengguna belum pernah menyimpan nama; `name` null berarti belum.
 */
export function useNameField(fallback = '') {
  const client = useQueryClient();
  const { data: name = null } = useQuery({ queryKey: ['name'], queryFn: () => read(NAME_KEY), ...FROM_PHONE });
  const saved = name ?? fallback;
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  // Namanya berubah (baru dimuat, atau diganti di layar lain): isian mengikuti.
  if (seen !== saved) {
    setSeen(saved);
    setDraft(saved);
  }
  const save = useCallback(() => {
    const next = draft.trim();
    if (next === saved) return;
    client.setQueryData(['name'], next);
    AsyncStorage.setItem(NAME_KEY, next).catch(() => {});
  }, [client, draft, saved]);
  return { name, draft, setDraft, save };
}

/** Teks pengganti angka saldo yang disembunyikan. */
export const MASKED = '••••';

/**
 * Saldo disembunyikan di Assets dan halaman detail koin, supaya aman dibuka di depan orang. Diingat di HP ini.
 * Selama belum dibaca dianggap tersembunyi, supaya angkanya tidak sempat kelihatan.
 */
export function useHideBalance() {
  const client = useQueryClient();
  const { data: hidden = true } = useQuery({
    queryKey: ['hide-balance'],
    queryFn: async () => (await read(HIDE_BALANCE_KEY)) === '1',
    ...FROM_PHONE,
  });
  const toggle = useCallback(() => {
    client.setQueryData(['hide-balance'], !hidden);
    AsyncStorage.setItem(HIDE_BALANCE_KEY, hidden ? '0' : '1').catch(() => {});
  }, [client, hidden]);
  return { hidden, toggle };
}
