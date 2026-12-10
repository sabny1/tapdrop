import { useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCAL_CURRENCY } from './config';

/**
 * Mata uang lokal yang dipilih pengguna (Profile). Dipakai untuk menampilkan "≈ 5.00 SGD" di semua layar dan
 * untuk mengetik harga di Receive. Tagihannya sendiri tetap dalam USDC. Default-nya dari
 * EXPO_PUBLIC_LOCAL_CURRENCY. Ini cuma pilihan tampilan, jadi cukup AsyncStorage.
 */
const CHOICES = ['sgd', 'usd', 'eur', 'gbp', 'jpy', 'aud', 'myr', 'idr', 'thb', 'php', 'vnd', 'inr', 'ngn', 'brl'];
export const CURRENCIES = CHOICES.includes(LOCAL_CURRENCY) ? CHOICES : [LOCAL_CURRENCY, ...CHOICES];

const STORAGE_KEY = 'tapdrop.currency.v1';
const QUERY_KEY = ['currency'] as const;

async function loadCurrency(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    return saved && CURRENCIES.includes(saved) ? saved : LOCAL_CURRENCY;
  } catch {
    return LOCAL_CURRENCY;
  }
}

/** Mata uang pilihan, dipakai bersama semua layar. Selama belum dimuat: default build. */
export function useCurrency() {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: loadCurrency,
    staleTime: Infinity,
    gcTime: Infinity,
    // Dibaca dari penyimpanan HP, jadi tetap jalan tanpa internet.
    networkMode: 'always',
  });
  const setCurrency = useCallback(
    (next: string) => {
      client.setQueryData(QUERY_KEY, next);
      // Gagal disimpan: pilihannya tetap berlaku sampai app ditutup.
      AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
    },
    [client],
  );
  return { currency: data ?? LOCAL_CURRENCY, setCurrency };
}
