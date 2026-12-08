import React, { type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js';
import { APP_IDENTITY, MWA_CHAIN, RPC_URL } from '../config';
import { SessionProvider } from '../session';
import { walletAuthorizationCache } from '../walletCache';

// Dari template Solana Mobile (expo-web3js-wallet): React Query untuk data on-chain dan harga,
// MobileWalletProvider untuk wallet. Tapdrop memakai satu jaringan (CLUSTER di config.ts), jadi
// MobileWalletProvider dipasang langsung tanpa ClusterProvider milik template.

// Gagal cepat lalu biarkan pengguna menarik layar untuk mencoba lagi, daripada menunggu 3x retry.
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <MobileWalletProvider
        chain={MWA_CHAIN}
        endpoint={RPC_URL}
        identity={APP_IDENTITY}
        cache={walletAuthorizationCache}
        commitmentOrConfig="confirmed"
      >
        <SessionProvider>{children}</SessionProvider>
      </MobileWalletProvider>
    </QueryClientProvider>
  );
}
