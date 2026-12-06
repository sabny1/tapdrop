import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { RPC_URL } from './config';
import { friendlyError } from './errors';
import { getWalletTokens, type WalletToken } from './payment';
import { connectWallet, disconnectWallet, restoreWallet, type LoginMethod, type WalletSession } from './wallet';

/** restoring: sesi tersimpan sedang dibaca (tertutup intro); signedOut: layar login; signedIn: tab app. */
export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn';

type SessionValue = {
  status: SessionStatus;
  session: WalletSession | null;
  /**
   * Saldo wallet yang login; null = belum dimuat. Setelah logout masih berisi saldo terakhir (tab app
   * sedang memudar keluar); login berikutnya mengosongkannya.
   */
  tokens: WalletToken[] | null;
  /** Pesan kalau muat saldo terakhir gagal. */
  balanceError: string | null;
  /** Muat ulang saldo. Tidak pernah melempar error: kegagalannya masuk ke `balanceError`. */
  refreshBalances: () => Promise<void>;
  /** Hubungkan wallet. Melempar error dari wallet (dibatalkan, tidak ada wallet, ...). */
  login: (method: LoginMethod) => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

/**
 * Sesi login (wallet yang terhubung) dan saldonya, dipakai bersama oleh semua tab. Saat ganti
 * akun atau logout, hasil muat saldo yang datang terlambat untuk akun lama dibuang.
 */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const connection = useMemo(() => new Connection(RPC_URL, 'confirmed'), []);
  const [status, setStatus] = useState<SessionStatus>('restoring');
  const [session, setSession] = useState<WalletSession | null>(null);
  const [tokens, setTokens] = useState<WalletToken[] | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  // Akun aktif, langsung diperbarui saat login/logout (state baru berlaku di render berikutnya).
  const account = useRef<PublicKey | null>(null);

  const refreshBalances = useCallback(async () => {
    const pk = account.current;
    if (!pk) return;
    try {
      const list = await getWalletTokens(connection, pk);
      if (!account.current?.equals(pk)) return;
      setTokens(list);
      setBalanceError(null);
    } catch (e) {
      if (account.current?.equals(pk)) setBalanceError(friendlyError(e));
    }
  }, [connection]);

  const enter = useCallback(
    (next: WalletSession) => {
      if (!account.current?.equals(next.publicKey)) {
        setTokens(null);
        setBalanceError(null);
      }
      account.current = next.publicKey;
      setSession(next);
      setStatus('signedIn');
      refreshBalances();
    },
    [refreshBalances],
  );

  useEffect(() => {
    let alive = true;
    restoreWallet().then((saved) => {
      if (!alive) return;
      if (saved) enter(saved);
      else setStatus('signedOut');
    });
    return () => {
      alive = false;
    };
  }, [enter]);

  const login = useCallback(async (method: LoginMethod) => enter(await connectWallet(method)), [enter]);

  const logout = useCallback(async () => {
    // Saldo dan pesan error-nya dibiarkan: tab app masih terlihat sebentar sambil memudar. Login
    // berikutnya (akun apa pun) mengosongkan keduanya, karena `account` sudah null.
    account.current = null;
    await disconnectWallet();
    setSession(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo(
    () => ({ status, session, tokens, balanceError, refreshBalances, login, logout }),
    [status, session, tokens, balanceError, refreshBalances, login, logout],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession harus dipakai di dalam <SessionProvider>');
  return value;
}
