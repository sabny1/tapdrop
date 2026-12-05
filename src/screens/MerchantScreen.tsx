import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Share, Text, TextInput, Vibration, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { CLUSTER, LOCAL_CURRENCY, RPC_URL } from '../config';
import { usdcToLocal } from '../coingecko';
import { friendlyError } from '../errors';
import { createInvoice, waitForPayment } from '../merchant';
import { cancelNfc, isNfcCancelled, writeUriToTag } from '../nfc';
import { usePullToRefresh } from '../pullToRefresh';
import {
  Avatar,
  BigAmount,
  Button,
  Card,
  Chip,
  Divider,
  ErrorBanner,
  Keypad,
  Row,
  SuccessMark,
  TapTarget,
  applyKey,
  colors,
  shortAddress,
  styles,
} from '../ui';

type Step = 'form' | 'writing' | 'waiting' | 'paid' | 'static-written';

/**
 * Mode merchant. Merchant TIDAK wajib pakai ini: cukup punya alamat wallet Solana dan
 * stiker NFC berisi link Solana Pay. Mode ini memudahkan menulis stiker dan melihat
 * pembayaran masuk secara real-time.
 */
export function MerchantScreen() {
  const connection = useMemo(() => new Connection(RPC_URL, 'confirmed'), []);
  const [recipient, setRecipient] = useState(process.env.EXPO_PUBLIC_MERCHANT_WALLET ?? '');
  const [editingRecipient, setEditingRecipient] = useState(!process.env.EXPO_PUBLIC_MERCHANT_WALLET);
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('Demo Coffee');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const [localRate, setLocalRate] = useState<number | null>(null);
  // Nomor tagihan yang sedang berjalan. Batal, tagihan baru, atau pindah tab menaikkan nomor ini,
  // sehingga tulis NFC dan polling milik tagihan lama berhenti dan tidak lagi mengubah layar.
  const run = useRef(0);

  useEffect(() => {
    usdcToLocal().then(setLocalRate).catch(() => setLocalRate(null));
    return () => {
      run.current += 1;
      cancelNfc();
    };
  }, []);

  // Tarik ke bawah di form: muat ulang kurs lokal.
  const refreshRate = useCallback(
    () =>
      usdcToLocal()
        .then(setLocalRate)
        .catch(() => {}),
    [],
  );
  usePullToRefresh(step === 'form' ? refreshRate : null);

  const localText =
    localRate && Number(amount) > 0
      ? `≈ ${(Number(amount) * localRate).toFixed(2)} ${LOCAL_CURRENCY.toUpperCase()}`
      : 'Enter the amount to charge';

  async function start(isStatic: boolean) {
    setError(null);
    let recipientKey: PublicKey;
    try {
      recipientKey = new PublicKey(recipient.trim());
    } catch {
      setEditingRecipient(true);
      setError('Invalid merchant wallet address.');
      return;
    }
    const invoice = createInvoice(recipientKey, isStatic ? undefined : amount, label.trim());
    run.current += 1;
    const id = run.current;
    const stale = () => run.current !== id;
    setLink(invoice.url);

    setStep('writing');
    try {
      await writeUriToTag(invoice.url);
      Vibration.vibrate(40);
    } catch (e: any) {
      if (stale()) return;
      setStep('form');
      if (!isNfcCancelled(e)) setError(friendlyError(e));
      return;
    }
    if (stale()) return;

    if (isStatic) {
      setStep('static-written');
      return;
    }

    setStep('waiting');
    try {
      const result = await waitForPayment(connection, invoice.request, invoice.reference, stale);
      if (result && !stale()) {
        setSignature(result.signature);
        Vibration.vibrate([0, 30, 60, 30]);
        setStep('paid');
      }
    } catch (e: any) {
      if (stale()) return;
      setStep('form');
      setError(friendlyError(e));
    }
  }

  function reset(clearAmount = false) {
    run.current += 1; // hentikan tulis NFC / polling milik tagihan yang sedang berjalan
    cancelNfc();
    setStep('form');
    setSignature(null);
    setLink('');
    if (clearAmount) setAmount('');
  }

  /* ---------------- Lunas ---------------- */
  if (step === 'paid') {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <SuccessMark />
          <Text style={styles.hero}>Payment received</Text>
          <Text style={{ color: colors.text, fontSize: 44, fontWeight: '700', letterSpacing: -1.2 }}>
            +{amount} <Text style={{ fontSize: 18, color: colors.muted }}>USDC</Text>
          </Text>
        </View>
        <Card style={{ gap: 12 }}>
          <Row label="Store" value={label} />
          <Divider />
          <Row label="Transaction" value={signature ? shortAddress(signature) : '-'} />
        </Card>
        <Button title="New invoice" onPress={() => reset(true)} />
      </View>
    );
  }

  /* ---------------- Menulis / menunggu ---------------- */
  if (step !== 'form') {
    const title =
      step === 'writing'
        ? 'Hold phone to sticker'
        : step === 'waiting'
          ? 'Waiting for payment'
          : 'Static sticker ready';
    const sub =
      step === 'writing'
        ? 'Hold the back of your phone to a blank NFC sticker'
        : step === 'waiting'
          ? 'Ask the customer to tap the sticker with their phone'
          : 'Customers enter the amount themselves when they tap';
    return (
      <View style={styles.screen}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar label={label} size={36} />
          <Text style={[styles.value, { flex: 1 }]}>{label}</Text>
          {step === 'waiting' && <Chip label="● Live" filled />}
        </View>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <TapTarget active={step === 'waiting'} label={title} sublabel={sub} size={124} />
          {step !== 'static-written' && <BigAmount value={amount} unit="USDC" size={40} />}
        </View>

        {link ? (
          <Card style={{ gap: 8 }}>
            <Text style={styles.label}>Solana Pay link</Text>
            <Text style={styles.mono} selectable numberOfLines={3}>
              {link}
            </Text>
            <Chip label="Share / copy link" onPress={() => Share.share({ message: link }).catch(() => {})} />
          </Card>
        ) : null}

        <Button
          title={step === 'static-written' ? 'Done' : 'Cancel'}
          variant="secondary"
          onPress={() => reset()}
        />
      </View>
    );
  }

  /* ---------------- Form tagihan + keypad ---------------- */
  return (
    <View style={styles.screen}>
      <View style={{ gap: 8, marginTop: 6 }}>
        <Text style={styles.heroLeft}>Accept{'\n'}payments</Text>
        <Text style={styles.subtitle}>
          Enter an amount, write it to an NFC sticker, and customers just tap. You receive USDC ({CLUSTER}).
        </Text>
      </View>

      <Card style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar label={label} />
          <View style={{ flex: 1 }}>
            <TextInput
              value={label}
              onChangeText={setLabel}
              style={{ color: colors.text, fontSize: 16, fontWeight: '700', padding: 0 }}
              placeholder="Store name"
              placeholderTextColor={colors.faint}
            />
            <Pressable onPress={() => setEditingRecipient((v) => !v)}>
              <Text style={styles.label}>
                {recipient ? `Funds go to ${shortAddress(recipient.trim())}` : 'Set receiving wallet'}
                <Text style={{ color: colors.text, fontWeight: '700' }}>  {editingRecipient ? 'Close' : 'Edit'}</Text>
              </Text>
            </Pressable>
          </View>
        </View>

        {editingRecipient && (
          <TextInput
            style={styles.input}
            value={recipient}
            onChangeText={setRecipient}
            placeholder="Solana wallet address that receives USDC"
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}

        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 6 }}>
          <BigAmount value={amount || '0'} unit="USDC" size={54} />
          <Text style={styles.label}>{localText}</Text>
        </View>

        <Keypad onKey={(k) => setAmount((v) => applyKey(v, k))} />
      </Card>

      <ErrorBanner message={error} />
      <View style={{ flex: 1, minHeight: 4 }} />

      <Button
        title="Write invoice to NFC sticker"
        onPress={() => start(false)}
        disabled={!recipient || !(Number(amount) > 0)}
      />
      <Button
        title="Make a static sticker (no amount)"
        variant="ghost"
        onPress={() => start(true)}
        disabled={!recipient}
      />
    </View>
  );
}
