import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, Vibration, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { CLUSTER, LOCAL_CURRENCY, RPC_URL, USDC_MINT } from '../config';
import { usdcToLocal } from '../coingecko';
import { friendlyError } from '../errors';
import { cancelNfc, readUriFromTag } from '../nfc';
import {
  PaymentPlan,
  WalletToken,
  buildPaymentTransaction,
  getWalletTokens,
  preparePayment,
} from '../payment';
import { TransferRequest, parseTransferRequest } from '../solanaPay';
import { connectWallet, connectedWallet, signAndSend } from '../wallet';
import {
  Avatar,
  BigAmount,
  Button,
  Card,
  Chip,
  Divider,
  ErrorBanner,
  Keypad,
  ListRow,
  LogoBadge,
  Row,
  SectionLabel,
  SuccessMark,
  TapTarget,
  applyKey,
  colors,
  shortAddress,
  styles,
} from '../ui';

type Step = 'home' | 'scanning' | 'review' | 'sending' | 'done';

const TOKEN_COLORS = ['#2B2B31', '#5B3FBF', '#1F5FA8', '#B86B12', '#1E7F46'];

const fmt = (v: number, digits = 2) => v.toLocaleString(undefined, { maximumFractionDigits: digits });

export function BuyerScreen() {
  const connection = useMemo(() => new Connection(RPC_URL, 'confirmed'), []);
  const [step, setStep] = useState<Step>('home');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [request, setRequest] = useState<TransferRequest | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [showTestInput, setShowTestInput] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [wallet, setWallet] = useState<PublicKey | null>(connectedWallet());
  const [tokens, setTokens] = useState<WalletToken[]>([]);
  const [selected, setSelected] = useState<WalletToken | null>(null);
  const [plan, setPlan] = useState<PaymentPlan | null>(null);
  const [localRate, setLocalRate] = useState<number | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  useEffect(() => {
    usdcToLocal().then(setLocalRate).catch(() => setLocalRate(null));
    return cancelNfc;
  }, []);

  const usdcMint = USDC_MINT.toBase58();
  const usdcBalance = tokens.find((t) => t.mint === usdcMint)?.uiAmount ?? 0;
  const otherTokens = tokens.filter((t) => t.mint !== usdcMint);
  const amount = request?.amount ?? customAmount;
  const toLocal = (v: number) =>
    localRate ? `≈ ${(v * localRate).toFixed(2)} ${LOCAL_CURRENCY.toUpperCase()}` : null;

  const refreshTokens = useCallback(
    async (pk: PublicKey) => {
      const list = await getWalletTokens(connection, pk);
      setTokens(list);
      return list;
    },
    [connection],
  );

  function reset() {
    setStep('home');
    setError(null);
    setRequest(null);
    setPlan(null);
    setSelected(null);
    setCustomAmount('');
    setSignature(null);
    if (wallet) refreshTokens(wallet).catch(() => {});
  }

  function acceptLink(url: string) {
    setRequest(parseTransferRequest(url));
    setPlan(null);
    setSelected(null);
    setStep('review');
  }

  async function scan() {
    setError(null);
    setStep('scanning');
    try {
      acceptLink(await readUriFromTag());
      Vibration.vibrate(40);
    } catch (e: any) {
      setStep('home');
      setError(friendlyError(e));
    }
  }

  async function connect() {
    setError(null);
    setBusy(true);
    try {
      const pk = await connectWallet();
      setWallet(pk);
      const list = await refreshTokens(pk);
      if (list.length === 0) setError('Wallet ini masih kosong. Isi dulu dari faucet devnet.');
    } catch (e: any) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function choose(token: WalletToken) {
    if (!request) return;
    setSelected(token);
    setPlan(null);
    setError(null);
    setBusy(true);
    try {
      setPlan(await preparePayment(request, token, customAmount));
    } catch (e: any) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    if (!plan || !wallet) return;
    setError(null);
    setStep('sending');
    try {
      const { transaction, blockhash, lastValidBlockHeight } = await buildPaymentTransaction(
        connection,
        plan,
        wallet,
      );
      const sig = await signAndSend(transaction);
      await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
      setSignature(sig);
      Vibration.vibrate([0, 30, 60, 30]);
      setStep('done');
    } catch (e: any) {
      setStep('review');
      setError(friendlyError(e));
    }
  }

  /* ---------------- Selesai ---------------- */
  if (step === 'done') {
    const explorer = `https://explorer.solana.com/tx/${signature}${CLUSTER === 'devnet' ? '?cluster=devnet' : ''}`;
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <SuccessMark />
          <Text style={styles.hero}>Pembayaran berhasil</Text>
          <Text style={[styles.subtitle, { textAlign: 'center' }]}>
            ke {request?.label ?? shortAddress(request!.recipient.toBase58())}
          </Text>
        </View>
        <Card style={{ padding: 20, gap: 14 }}>
          <BigAmount value={amount} unit="USDC" size={44} />
          {toLocal(Number(amount)) && (
            <Text style={[styles.label, { textAlign: 'center' }]}>{toLocal(Number(amount))}</Text>
          )}
          <Divider />
          <Row label="Dibayar pakai" value={selected?.symbol ?? 'USDC'} />
          <Row label="Transaksi" value={signature ? shortAddress(signature) : '-'} />
          <Pressable onPress={() => Linking.openURL(explorer)}>
            <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', marginTop: 2 }}>
              Lihat di Solana Explorer ↗
            </Text>
          </Pressable>
        </Card>
        <Button title="Selesai" onPress={reset} />
      </View>
    );
  }

  /* ---------------- Review & bayar ---------------- */
  if (step === 'review' || step === 'sending') {
    const merchantName = request?.label ?? 'Merchant';
    const needsAmount = !request?.amount;
    return (
      <View style={styles.screen}>
        <Pressable onPress={reset} hitSlop={12} style={{ alignSelf: 'flex-start' }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>‹  Batal</Text>
        </Pressable>

        <Text style={styles.heroLeft}>Konfirmasi{'\n'}pembayaran</Text>

        <Card style={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar label={merchantName} />
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>{merchantName}</Text>
              <Text style={styles.label}>{shortAddress(request!.recipient.toBase58())}</Text>
            </View>
            <Chip label="USDC" />
          </View>

          <View style={{ alignItems: 'center', gap: 4, paddingVertical: 6 }}>
            <BigAmount value={amount || '0'} unit="USDC" />
            <Text style={styles.label}>
              {[toLocal(Number(amount || 0)), wallet ? `Saldo ${fmt(usdcBalance)} USDC` : null]
                .filter(Boolean)
                .join('  ·  ')}
            </Text>
          </View>

          {request?.message ? (
            <View style={[styles.input, { paddingVertical: 10 }]}>
              <Text style={styles.label}>✎  {request.message}</Text>
            </View>
          ) : null}

          {needsAmount && (
            <Keypad
              onKey={(k) => {
                setCustomAmount((v) => applyKey(v, k));
                setPlan(null);
                setSelected(null);
              }}
            />
          )}
        </Card>

        {!wallet || tokens.length === 0 ? (
          <Button title="Hubungkan wallet" variant="secondary" onPress={connect} loading={busy} />
        ) : (
          <>
            <SectionLabel>Bayar pakai</SectionLabel>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {tokens.map((t, i) => {
                const active = selected?.mint === t.mint;
                return (
                  <Pressable
                    key={t.mint}
                    disabled={busy || step === 'sending'}
                    onPress={() => choose(t)}
                    style={{
                      width: 118,
                      padding: 14,
                      gap: 10,
                      borderRadius: 22,
                      borderWidth: 1,
                      borderColor: active ? colors.ink : colors.border,
                      backgroundColor: active ? colors.ink : colors.surface,
                    }}
                  >
                    <Avatar label={t.symbol} size={34} color={TOKEN_COLORS[i % TOKEN_COLORS.length]} />
                    <View>
                      <Text style={{ color: active ? colors.inkText : colors.text, fontWeight: '700', fontSize: 15 }}>
                        {t.symbol}
                      </Text>
                      <Text style={{ color: active ? '#55555A' : colors.muted, fontSize: 13 }}>{fmt(t.uiAmount, 4)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        )}

        {busy && selected && <Text style={styles.label}>Cek likuiditas & harga {selected.symbol}…</Text>}

        {plan && (
          <Card style={{ gap: 10 }}>
            <Row label="Merchant menerima" value={`${plan.amount} USDC`} strong />
            {plan.quote ? (
              <>
                <Row label={`Maks. ${plan.payWith.symbol} terpakai`} value={plan.maxInputUi.toFixed(6)} />
                <Row label="Dampak harga" value={`${((plan.priceImpact ?? 0) * 100).toFixed(2)}%`} />
                <Chip label="✓ Lolos cek likuiditas" />
              </>
            ) : (
              <Row label="Swap" value="Tidak perlu" />
            )}
          </Card>
        )}

        <ErrorBanner message={error} />
        <View style={{ flex: 1 }} />
        <Button
          title={step === 'sending' ? 'Menunggu konfirmasi wallet…' : `Bayar ${amount ? amount + ' USDC' : ''}`}
          onPress={pay}
          disabled={!plan || busy}
          loading={step === 'sending'}
        />
      </View>
    );
  }

  /* ---------------- Sedang scan NFC ---------------- */
  if (step === 'scanning') {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <TapTarget
            active
            size={140}
            label="Dekatkan ke stiker"
            sublabel="Tempelkan bagian belakang HP ke stiker NFC merchant"
          />
        </View>
        <Button
          title="Batal"
          variant="secondary"
          onPress={() => {
            cancelNfc();
            setStep('home');
          }}
        />
      </View>
    );
  }

  /* ---------------- Beranda ---------------- */
  return (
    <View style={styles.screen}>
      <View style={{ alignItems: 'center', gap: 18, marginTop: 14, marginBottom: 6 }}>
        <LogoBadge size={60} />
        <Text style={styles.hero}>Bayar pakai token{'\n'}apa saja, cukup{'\n'}satu tap.</Text>
        <Text style={[styles.subtitle, { textAlign: 'center', maxWidth: 310 }]}>
          Merchant langsung terima USDC. Kamu bebas bayar pakai SOL, JUP, BONK, dan token lain.
        </Text>
      </View>

      <Card style={{ padding: 8, gap: 2 }}>
        <ListRow
          highlight
          icon="usdc"
          title="Saldo USDC"
          subtitle={wallet ? (toLocal(usdcBalance) ?? `Jaringan ${CLUSTER}`) : 'Hubungkan wallet untuk lihat saldo'}
          value={wallet ? fmt(usdcBalance) : '—'}
        />
        <ListRow
          icon="wallet"
          title="Wallet"
          value={busy ? 'Menghubungkan…' : wallet ? shortAddress(wallet.toBase58()) : 'Hubungkan'}
          chevron
          onPress={busy ? undefined : wallet ? () => refreshTokens(wallet).catch(() => {}) : connect}
        />
        <ListRow
          icon="coins"
          title="Token lain"
          value={wallet ? `${otherTokens.length} token` : '—'}
        />
        <ListRow
          icon="link"
          title="Belum punya stiker?"
          subtitle="Tempel link solana: untuk tes"
          chevron
          onPress={() => setShowTestInput((v) => !v)}
        />
        {showTestInput && (
          <View style={{ padding: 8, gap: 10 }}>
            <TextInput
              style={styles.input}
              placeholder="solana:..."
              placeholderTextColor={colors.faint}
              value={manualLink}
              onChangeText={setManualLink}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Button
              title="Pakai link ini"
              variant="secondary"
              disabled={!manualLink}
              onPress={() => {
                try {
                  setError(null);
                  acceptLink(manualLink);
                } catch (e: any) {
                  setError(friendlyError(e));
                }
              }}
            />
          </View>
        )}
      </Card>

      <ErrorBanner message={error} />
      <View style={{ flex: 1, minHeight: 8 }} />
      <Button title="Tap untuk bayar" onPress={scan} />
    </View>
  );
}
