import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { CLUSTER, USDC_MINT, WSOL_MINT } from '../config';
import { CURRENCIES, useCurrency } from '../currency';
import { localMoney } from '../money';
import { useNameField } from '../profile';
import { NETWORK_NOTE } from '../networkText';
import { useLocalRate, useSolPrice } from '../coingecko';
import { confirm } from '../haptics';
import { usePullToRefresh } from '../pullToRefresh';
import { useSession } from '../session';
import {
  Avatar,
  Button,
  Card,
  Chip,
  CoinGeckoCredit,
  ErrorBanner,
  ListRow,
  Pill,
  SectionLabel,
  Sheet,
  colors,
  shortAddress,
  styles,
} from '../ui';
import { IS_SEEKER } from '../wallet';
import { TokenLogo } from '../components/TokenLogo';

const TOKEN_COLORS = ['#5B3FBF', '#1F5FA8', '#B86B12', '#1E7F46', '#2B2B31'];

const fmt = (v: number, digits = 2) => v.toLocaleString('en-US', { maximumFractionDigits: digits });

/** Warna avatar yang selalu sama untuk alamat yang sama. */
function addressColor(address: string) {
  let hash = 0;
  for (let i = 0; i < address.length; i++) hash = (hash * 31 + address.charCodeAt(i)) | 0;
  return `hsl(${Math.abs(hash) % 360}, 45%, 34%)`;
}

/** Tab Profile: wallet yang login, saldo semua token, dan logout. */
export function ProfileScreen() {
  const { session: liveSession, tokens, balanceError, refreshBalances, logout } = useSession();
  // Tab ini hanya terpasang selama login. Setelah logout, tab app masih terlihat sebentar sambil
  // memudar, jadi isinya tetap digambar dari sesi saat tab ini dibuka.
  const [openedWith] = useState(liveSession);
  const session = liveSession ?? openedWith;
  const { localRate, refreshRate } = useLocalRate();
  const { solPrice, refreshSolPrice } = useSolPrice();
  const { currency, setCurrency } = useCurrency();
  const [pickingCurrency, setPickingCurrency] = useState(false);
  const nameField = useNameField();
  const [copied, setCopied] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  // Tarik ke bawah: muat ulang saldo dan kurs.
  const refresh = useCallback(async () => {
    await Promise.all([refreshRate(), refreshSolPrice(), refreshBalances()]);
  }, [refreshRate, refreshSolPrice, refreshBalances]);
  usePullToRefresh(refresh);

  if (!session) return null;
  const address = session.publicKey.toBase58();
  const usdcMint = USDC_MINT.toBase58();
  const solMint = WSOL_MINT.toBase58();
  const usdc = tokens?.find((t) => t.mint === usdcMint)?.uiAmount ?? 0;
  const sol = tokens?.find((t) => t.mint === solMint)?.uiAmount ?? 0;
  const others = tokens?.filter((t) => t.mint !== usdcMint && t.mint !== solMint) ?? [];
  const loading = tokens === null;

  async function copy() {
    try {
      await Clipboard.setStringAsync(address);
    } catch {
      return;
    }
    confirm();
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1600);
  }

  async function doLogout() {
    setLeaving(true);
    try {
      await logout(); // layar login menggantikan tab app (Stack.Protected)
    } finally {
      setLeaving(false);
      setConfirmLogout(false);
    }
  }

  const explorer = `https://explorer.solana.com/address/${address}${CLUSTER === 'devnet' ? '?cluster=devnet' : ''}`;
  const walletName = session.walletName ?? (session.method === 'seeker' ? 'Seed Vault Wallet' : 'Solana wallet');

  return (
    <View style={styles.screen}>
      <Card style={{ gap: 16, marginTop: 6 }}>
        <View style={s.identity}>
          <Avatar label={nameField.name || address} size={56} color={addressColor(address)} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={styles.title}>{nameField.name || shortAddress(address)}</Text>
            <View style={s.pills}>
              <Pill label={CLUSTER} tone="positive" />
              {IS_SEEKER ? <Pill label="Seeker" tone="purple" /> : null}
            </View>
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Name or store name</Text>
          <TextInput
            style={styles.input}
            value={nameField.draft}
            onChangeText={nameField.setDraft}
            onEndEditing={nameField.save}
            maxLength={40}
            placeholder="Add your name"
            placeholderTextColor={colors.faint}
            accessibilityLabel="Name or store name"
            returnKeyType="done"
          />
        </View>

        <View style={[styles.input, { gap: 6 }]}>
          <Text style={styles.label}>Wallet address</Text>
          <Text selectable style={[styles.mono, s.address]}>
            {address}
          </Text>
        </View>

        <View style={s.buttons}>
          <Button
            title={copied ? 'Copied ✓' : 'Copy address'}
            variant="secondary"
            onPress={copy}
            style={{ flex: 1 }}
          />
          <Button
            title="Explorer ↗"
            variant="secondary"
            onPress={() => Linking.openURL(explorer).catch(() => {})}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      <SectionLabel>Balances</SectionLabel>
      <Card style={{ padding: 8, gap: 2 }}>
        <ListRow
          highlight
          icon="usdc"
          logo={<TokenLogo uri={null} symbol="USDC" size={38} />}
          title="USDC"
          subtitle={localRate ? localMoney(usdc, localRate, currency) : 'Stablecoin'}
          value={loading ? '…' : fmt(usdc)}
        />
        <ListRow
          icon="coins"
          logo={<TokenLogo uri={null} symbol="SOL" size={38} />}
          title="SOL"
          subtitle={
            localRate && solPrice
              ? `${localMoney(sol * solPrice, localRate, currency)} · pays network fees`
              : 'Pays network fees'
          }
          value={loading ? '…' : fmt(sol, 4)}
        />
        {others.map((t, i) => (
          <View key={t.mint} style={s.tokenRow}>
            <TokenLogo uri={null} symbol={t.symbol} size={38} fallbackColor={TOKEN_COLORS[i % TOKEN_COLORS.length]} />
            <Text style={[styles.value, { flex: 1 }]}>{t.symbol}</Text>
            <Text style={s.tokenAmount}>{fmt(t.uiAmount, 4)}</Text>
          </View>
        ))}
        {/* Halaman Assets membaca wallet ini di mainnet (harga pasar), apa pun jaringan pembayarannya. */}
        <ListRow
          icon="coins"
          title="All assets"
          subtitle={CLUSTER === 'mainnet' ? 'Live prices and charts' : 'Mainnet coins, live prices and charts'}
          chevron
          onPress={() => router.push('/assets')}
        />
      </Card>
      {/* Kurs lokal di baris USDC berasal dari CoinGecko. */}
      {localRate ? <CoinGeckoCredit /> : null}
      <ErrorBanner message={balanceError} />

      <SectionLabel>Stores</SectionLabel>
      <Card style={{ padding: 8, gap: 2 }}>
        <ListRow
          icon="net"
          title="Nearby merchants"
          subtitle="Stores that take Tapdrop"
          chevron
          onPress={() => router.push('/stores')}
        />
        <ListRow
          icon="link"
          title="My store"
          subtitle="List your store and set it open or closed"
          chevron
          onPress={() => router.push('/my-store')}
        />
      </Card>

      <SectionLabel>Account</SectionLabel>
      <Card style={{ padding: 8, gap: 2 }}>
        <ListRow
          icon="wallet"
          title={walletName}
          subtitle={session.method === 'seeker' ? 'Signed in with Seeker' : 'Signed in with Mobile Wallet Adapter'}
        />
        <ListRow icon="net" title="Network" subtitle={NETWORK_NOTE} value={CLUSTER} />
        <ListRow
          icon="coins"
          title="Local currency"
          subtitle="Shown next to USDC, and for typing a price"
          value={currency.toUpperCase()}
          chevron
          onPress={() => setPickingCurrency(true)}
        />
      </Card>

      <View style={{ flex: 1, minHeight: 8 }} />
      <Button title="Log out" variant="danger" onPress={() => setConfirmLogout(true)} />

      <Sheet visible={pickingCurrency} onClose={() => setPickingCurrency(false)}>
        <Text style={styles.title}>Local currency</Text>
        <Text style={styles.subtitle}>Charges are always paid in USDC. Rates come from CoinGecko.</Text>
        <View style={s.currencies}>
          {CURRENCIES.map((code) => (
            <Chip
              key={code}
              label={code.toUpperCase()}
              filled={code === currency}
              onPress={() => {
                setCurrency(code);
                setPickingCurrency(false);
              }}
            />
          ))}
        </View>
        <Button title="Cancel" variant="ghost" onPress={() => setPickingCurrency(false)} />
      </Sheet>

      <Sheet visible={confirmLogout} onClose={() => !leaving && setConfirmLogout(false)}>
        <Text style={styles.title}>Log out of Tapdrop?</Text>
        <Text style={styles.subtitle}>
          Your funds stay in your wallet. You can connect again anytime.
        </Text>
        <View style={{ gap: 4, marginTop: 4 }}>
          <Button title="Log out" variant="danger" onPress={doLogout} loading={leaving} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirmLogout(false)} disabled={leaving} />
        </View>
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  currencies: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginVertical: 6 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pills: { flexDirection: 'row', gap: 6 },
  address: { color: colors.text, fontSize: 14, lineHeight: 20 },
  buttons: { flexDirection: 'row', gap: 10 },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  tokenAmount: { color: colors.muted, fontSize: 14, fontWeight: '500' },
});
