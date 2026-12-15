import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Connection, VersionedTransaction } from '@solana/web3.js';
import { skipToken, useQuery } from '@tanstack/react-query';
import { MobileWalletProviderContext, useMobileWallet } from '@wallet-ui/react-native-web3js';
import { friendlyError } from './errors';
import { getWalletTokens, type WalletToken } from './payment';
import {
  connectWallet,
  loadWalletInfo,
  saveWalletInfo,
  signAndSend,
  signText,
  type LoginMethod,
  type WalletInfo,
  type WalletSession,
} from './wallet';

/** restoring: sesi tersimpan sedang dibaca (tertutup intro); signedOut: layar login; signedIn: tab app. */
export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn';

type SessionValue = {
  status: SessionStatus;
  session: WalletSession | null;
  /**
   * Saldo wallet yang login; null = belum dimuat. Setelah logout masih berisi saldo terakhir akun itu
   * (tab app sedang memudar keluar); login berikutnya, juga dengan akun yang sama, mulai dari null.
   */
  tokens: WalletToken[] | null;
  /** Pesan kalau muat saldo terakhir gagal. */
  balanceError: string | null;
  /** Muat ulang saldo. Tidak pernah melempar error: kegagalannya masuk ke `balanceError`. */
  refreshBalances: () => Promise<void>;
  /** Hubungkan wallet. Melempar error dari wallet (dibatalkan, tidak ada wallet, ...). */
  login: (method: LoginMethod) => Promise<void>;
  logout: () => Promise<void>;
  /** Wallet menandatangani lalu mengirim transaksi (lihat wallet.ts). Mengembalikan signature. */
  signAndSend: (tx: VersionedTransaction, minContextSlot: number) => Promise<string>;
  /** Tanda tangan teks oleh akun yang login (untuk mendaftarkan toko). */
  signText: (message: string) => Promise<Uint8Array>;
};

const SessionContext = createContext<SessionValue | null>(null);

/** Koneksi RPC bersama, milik MobileWalletProvider (lihat components/app-providers.tsx). */
export function useConnection(): Connection {
  return useContext(MobileWalletProviderContext).connection;
}

/**
 * Sesi login (wallet yang terhubung) dan saldonya, dipakai bersama oleh semua tab. Akun dan izin
 * wallet dipegang MobileWalletProvider dari template Solana Mobile; di sini ditambah wallet mana yang
 * dipakai (untuk Seeker Connect) dan saldo akun itu lewat React Query.
 */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { account, connection, disconnect, store, chain, identity } = useMobileWallet();
  const wallet = useMemo(() => ({ store, chain, identity }), [store, chain, identity]);
  const [restored, setRestored] = useState(false);
  const [info, setInfo] = useState<WalletInfo | null>(null);

  // Izin wallet dan info wallet tersimpan dibaca sekali saat app dibuka (masih tertutup intro).
  // MobileWalletProvider juga membaca izinnya sendiri; dibaca lagi di sini supaya tahu kapan selesai.
  useEffect(() => {
    let alive = true;
    Promise.all([store.fetch().catch(() => null), loadWalletInfo()]).then(([, saved]) => {
      if (!alive) return;
      setInfo(saved);
      setRestored(true);
    });
    return () => {
      alive = false;
    };
  }, [store]);

  const publicKey = account?.address ?? null;
  const address = publicKey?.toBase58() ?? null;
  // Akun yang terakhir login; tetap diingat setelah logout (untuk saldo selama tab app memudar).
  const [lastAddress, setLastAddress] = useState<string | null>(null);
  if (address && address !== lastAddress) setLastAddress(address);
  // Nomor login, bagian dari key: setiap login punya entri cache sendiri, jadi tidak mewarisi saldo
  // (atau permintaan yang masih berjalan) dari login sebelumnya, juga dengan akun yang sama.
  const [loginNo, setLoginNo] = useState(0);
  const balances = useQuery({
    queryKey: ['wallet-tokens', connection.rpcEndpoint, address, loginNo],
    queryFn: publicKey ? () => getWalletTokens(connection, publicKey) : skipToken,
    // Saldo akun yang logout langsung dibuang dari cache.
    gcTime: 0,
    // Setelah logout tab app masih terlihat sebentar sambil memudar: saldo login itu tetap tampil,
    // tapi tidak pernah saldo akun lain atau login sebelumnya.
    placeholderData: (previous, previousQuery) =>
      !publicKey && previousQuery?.queryKey[2] === lastAddress && previousQuery?.queryKey[3] === loginNo
        ? previous
        : undefined,
  });
  const { refetch } = balances;
  const refreshBalances = useCallback(async () => {
    if (publicKey) await refetch();
  }, [publicKey, refetch]);

  const login = useCallback(
    async (method: LoginMethod) => {
      const { authorization, info: next } = await connectWallet(wallet, method);
      // Info wallet dulu, baru akunnya: begitu akun muncul (tab app dibuka), info-nya sudah benar.
      setInfo(next);
      saveWalletInfo(next);
      setLoginNo((n) => n + 1);
      await store.persist(authorization);
    },
    [wallet, store],
  );

  const logout = useCallback(async () => {
    // Izin di aplikasi wallet tidak diubah; Tapdrop hanya melupakan wallet ini.
    await disconnect();
    saveWalletInfo(null);
    setInfo(null);
  }, [disconnect]);

  const send = useCallback(
    (tx: VersionedTransaction, minContextSlot: number) => signAndSend(wallet, info, tx, minContextSlot),
    [wallet, info],
  );
  const sign = useCallback(
    (message: string) => {
      if (!publicKey) return Promise.reject(new Error('Connect a wallet first.'));
      return signText(wallet, info, publicKey, message);
    },
    [wallet, info, publicKey],
  );

  const session = useMemo<WalletSession | null>(
    () =>
      publicKey ? { publicKey, method: info?.method ?? 'other', walletName: info?.walletName ?? null } : null,
    [publicKey, info],
  );
  const status: SessionStatus = !restored ? 'restoring' : session ? 'signedIn' : 'signedOut';
  const tokens = balances.data ?? null;
  const balanceError = balances.error ? friendlyError(balances.error) : null;

  const value = useMemo(
    () => ({ status, session, tokens, balanceError, refreshBalances, login, logout, signAndSend: send, signText: sign }),
    [status, session, tokens, balanceError, refreshBalances, login, logout, send, sign],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession harus dipakai di dalam <SessionProvider>');
  return value;
}
