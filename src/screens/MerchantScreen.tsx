import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Share, Text, TextInput, Vibration, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { CLUSTER, LOCAL_CURRENCY, RPC_URL } from '../config';
import { usdcToLocal } from '../coingecko';
import { friendlyError } from '../errors';
import { createInvoice, waitForPayment } from '../merchant';
import { cancelNfc, writeUriToTag } from '../nfc';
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
  const cancelled = useRef(false);

  useEffect(() => {
    usdcToLocal().then(setLocalRate).catch(() => setLocalRate(null));
    return () => {
      cancelled.current = true;
      cancelNfc();
    };
  }, []);

  const localText =
    localRate && Number(amount) > 0
      ? `≈ ${(Number(amount) * localRate).toFixed(2)} ${LOCAL_CURRENCY.toUpperCase()}`
      : 'Masukkan nominal tagihan';

  async function start(isStatic: boolean) {
    setError(null);
    let recipientKey: PublicKey;
    try {
      recipientKey = new PublicKey(recipient.trim());
    } catch {
      setEditingRecipient(true);
      setError('Alamat wallet merchant tidak valid.');
      return;
    }
    const invoice = createInvoice(recipientKey, isStatic ? undefined : amount, label.trim());
    setLink(invoice.url);

    setStep('writing');
    try {
      await writeUriToTag(invoice.url);
      Vibration.vibrate(40);
    } catch (e: any) {
      if (cancelled.current) return;
      setStep('form');
      setError(friendlyError(e));
      return;
    }

    if (isStatic) {
      setStep('static-written');
      return;
    }

    setStep('waiting');
    cancelled.current = false;
    try {
      const result = await waitForPayment(
        connection,
        invoice.request,
        invoice.reference,
        () => cancelled.current,
      );
      if (result) {
        setSignature(result.signature);
        Vibration.vibrate([0, 30, 60, 30]);
        setStep('paid');
      }
    } catch (e: any) {
      setStep('form');
      setError(friendlyError(e));
    }
  }

  function reset(clearAmount = false) {
    cancelled.current = true;
    cancelNfc();
    setStep('form');
    setSignature(null);
    setLink('');
    if (clearAmount) setAmount('');
    // Biarkan start() berikutnya memulai polling baru.
    setTimeout(() => (cancelled.current = false), 0);
  }

  /* ---------------- Lunas ---------------- */
  if (step === 'paid') {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <SuccessMark />
          <Text style={styles.hero}>Pembayaran masuk</Text>
          <Text style={{ color: colors.text, fontSize: 44, fontWeight: '700', letterSpacing: -1.2 }}>
            +{amount} <Text style={{ fontSize: 18, color: colors.muted }}>USDC</Text>
          </Text>
        </View>
        <Card style={{ gap: 12 }}>
          <Row label="Toko" value={label} />
          <Divider />
          <Row label="Transaksi" value={signature ? shortAddress(signature) : '-'} />
        </Card>
        <Button title="Tagihan baru" onPress={() => reset(true)} />
      </View>
    );
  }

  /* ---------------- Menulis / menunggu ---------------- */
  if (step !== 'form') {
    const title =
      step === 'writing'
        ? 'Tempel HP ke stiker'
        : step === 'waiting'
          ? 'Menunggu pembayaran'
          : 'Stiker statis siap';
    const sub =
      step === 'writing'
        ? 'Dekatkan bagian belakang HP ke stiker NFC kosong'
        : step === 'waiting'
          ? 'Minta pembeli tap stiker dengan HP-nya'
          : 'Pembeli akan mengisi nominal sendiri saat tap';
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
            <Text style={styles.label}>Link Solana Pay</Text>
            <Text style={styles.mono} selectable numberOfLines={3}>
              {link}
            </Text>
            <Chip label="Bagikan / salin link" onPress={() => Share.share({ message: link }).catch(() => {})} />
          </Card>
        ) : null}

        <Button
          title={step === 'static-written' ? 'Selesai' : 'Batal'}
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
        <Text style={styles.heroLeft}>Terima{'\n'}pembayaran</Text>
        <Text style={styles.subtitle}>
          Masukkan nominal, tulis ke stiker NFC, pembeli tinggal tap. Dana masuk sebagai USDC ({CLUSTER}).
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
              placeholder="Nama toko"
              placeholderTextColor={colors.faint}
            />
            <Pressable onPress={() => setEditingRecipient((v) => !v)}>
              <Text style={styles.label}>
                {recipient ? `Dana masuk ke ${shortAddress(recipient.trim())}` : 'Atur wallet penerima'}
                <Text style={{ color: colors.text, fontWeight: '700' }}>  {editingRecipient ? 'Tutup' : 'Ubah'}</Text>
              </Text>
            </Pressable>
          </View>
        </View>

        {editingRecipient && (
          <TextInput
            style={styles.input}
            value={recipient}
            onChangeText={setRecipient}
            placeholder="Alamat wallet Solana penerima USDC"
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
        title="Tulis tagihan ke stiker NFC"
        onPress={() => start(false)}
        disabled={!recipient || !(Number(amount) > 0)}
      />
      <Button
        title="Buat stiker statis (tanpa nominal)"
        variant="ghost"
        onPress={() => start(true)}
        disabled={!recipient}
      />
    </View>
  );
}
