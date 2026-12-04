import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { CLUSTER, LOCAL_CURRENCY, RPC_URL } from '../config';
import { usdcToLocal } from '../coingecko';
import { cancelNfc, readUriFromTag } from '../nfc';
import {
  PaymentPlan,
  WalletToken,
  buildPaymentTransaction,
  describePlan,
  getWalletTokens,
  preparePayment,
} from '../payment';
import { TransferRequest, parseTransferRequest } from '../solanaPay';
import { connectWallet, connectedWallet, signAndSend } from '../wallet';
import { Button, Card, ErrorText, colors, styles } from '../ui';

type Step = 'idle' | 'scanning' | 'review' | 'sending' | 'done';

export function BuyerScreen() {
  const connection = useMemo(() => new Connection(RPC_URL, 'confirmed'), []);
  const [step, setStep] = useState<Step>('idle');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [request, setRequest] = useState<TransferRequest | null>(null);
  const [customAmount, setCustomAmount] = useState('');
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

  const amount = request?.amount ?? customAmount;

  function reset() {
    setStep('idle');
    setError(null);
    setRequest(null);
    setPlan(null);
    setSelected(null);
    setCustomAmount('');
    setSignature(null);
  }

  function acceptLink(url: string) {
    const req = parseTransferRequest(url);
    setRequest(req);
    setStep('review');
  }

  async function scan() {
    setError(null);
    setStep('scanning');
    try {
      acceptLink(await readUriFromTag());
    } catch (e: any) {
      setStep('idle');
      setError(e?.message ?? String(e));
    }
  }

  async function connect() {
    setError(null);
    setBusy(true);
    try {
      const pk = await connectWallet();
      setWallet(pk);
      const list = await getWalletTokens(connection, pk);
      setTokens(list);
      if (list.length === 0) setError('Wallet ini kosong.');
    } catch (e: any) {
      setError(e?.message ?? String(e));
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
      setError(e?.message ?? String(e));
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
      setStep('done');
    } catch (e: any) {
      setStep('review');
      setError(e?.message ?? String(e));
    }
  }

  const localText =
    localRate && amount && Number(amount) > 0
      ? `≈ ${(Number(amount) * localRate).toFixed(2)} ${LOCAL_CURRENCY.toUpperCase()}`
      : null;

  if (step === 'idle' || step === 'scanning') {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Bayar</Text>
        <Card>
          <Text style={styles.value}>
            {step === 'scanning'
              ? 'Tempelkan bagian belakang HP ke stiker NFC merchant…'
              : 'Tap HP ke stiker NFC merchant untuk mulai bayar.'}
          </Text>
        </Card>
        {step === 'scanning' ? (
          <Button
            title="Batal"
            variant="secondary"
            onPress={() => {
              cancelNfc();
              setStep('idle');
            }}
          />
        ) : (
          <Button title="Tap untuk bayar" onPress={scan} />
        )}

        <Text style={[styles.label, { marginTop: 16 }]}>
          Belum punya stiker? Tempel link solana: di sini untuk tes.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="solana:..."
          placeholderTextColor={colors.muted}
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
              setError(e?.message ?? String(e));
            }
          }}
        />
        <ErrorText message={error} />
        <Text style={styles.label}>Jaringan: {CLUSTER}</Text>
      </View>
    );
  }

  if (step === 'done') {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Pembayaran berhasil ✓</Text>
        <Card>
          <Text style={styles.big}>{amount} USDC</Text>
          {localText && <Text style={styles.label}>{localText}</Text>}
          <Text style={styles.label}>ke {request?.label ?? request?.recipient.toBase58()}</Text>
          <Text style={styles.label} selectable>
            Tx: {signature}
          </Text>
        </Card>
        <Button title="Selesai" onPress={reset} />
      </View>
    );
  }

  // step === 'review' | 'sending'
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{request?.label ?? 'Merchant'}</Text>
      <Card>
        <Text style={styles.label}>Tagihan</Text>
        {request?.amount ? (
          <Text style={styles.big}>{request.amount} USDC</Text>
        ) : (
          <TextInput
            style={styles.input}
            placeholder="Nominal USDC"
            placeholderTextColor={colors.muted}
            keyboardType="decimal-pad"
            value={customAmount}
            onChangeText={(t) => {
              setCustomAmount(t);
              setPlan(null);
            }}
          />
        )}
        {localText && <Text style={styles.label}>{localText}</Text>}
        {request?.message && <Text style={styles.label}>{request.message}</Text>}
      </Card>

      {!wallet || tokens.length === 0 ? (
        <Button title="Hubungkan wallet" onPress={connect} loading={busy} />
      ) : (
        <>
          <Text style={styles.label}>Bayar pakai</Text>
          {tokens.map((t) => (
            <Pressable
              key={t.mint}
              onPress={() => choose(t)}
              disabled={busy || step === 'sending'}
              style={[styles.tokenRow, selected?.mint === t.mint && styles.tokenRowActive]}
            >
              <Text style={styles.value}>{t.symbol}</Text>
              <Text style={styles.label}>{t.uiAmount.toLocaleString()}</Text>
            </Pressable>
          ))}
        </>
      )}

      {plan && (
        <Card>
          <Text style={styles.label}>Rincian</Text>
          <Text style={styles.value}>{describePlan(plan)}</Text>
          {plan.priceImpact !== undefined && (
            <Text style={styles.label}>
              Dampak harga {(plan.priceImpact * 100).toFixed(2)}% · lolos cek likuiditas
            </Text>
          )}
        </Card>
      )}

      <ErrorText message={error} />
      <Button
        title={step === 'sending' ? 'Menunggu wallet…' : 'Bayar'}
        onPress={pay}
        disabled={!plan || busy}
        loading={step === 'sending'}
      />
      <Button title="Batal" variant="secondary" onPress={reset} disabled={step === 'sending'} />
    </View>
  );
}
