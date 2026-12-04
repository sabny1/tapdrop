import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { RPC_URL, USDC_DECIMALS } from '../config';
import { createInvoice, waitForPayment } from '../merchant';
import { cancelNfc, writeUriToTag } from '../nfc';
import { Button, Card, ErrorText, colors, styles } from '../ui';

type Step = 'form' | 'writing' | 'waiting' | 'paid' | 'static-written';

/**
 * Mode merchant. Merchant TIDAK wajib pakai ini: cukup punya alamat wallet Solana dan
 * stiker NFC berisi link Solana Pay. Mode ini memudahkan menulis stiker dan melihat
 * pembayaran masuk secara real-time.
 */
export function MerchantScreen() {
  const connection = useMemo(() => new Connection(RPC_URL, 'confirmed'), []);
  const [recipient, setRecipient] = useState(process.env.EXPO_PUBLIC_MERCHANT_WALLET ?? '');
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('Demo Coffee');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    return () => {
      cancelled.current = true;
      cancelNfc();
    };
  }, []);

  async function start() {
    setError(null);
    let recipientKey: PublicKey;
    try {
      recipientKey = new PublicKey(recipient.trim());
    } catch {
      setError('Alamat wallet merchant tidak valid.');
      return;
    }
    const invoice = createInvoice(recipientKey, amount.trim() || undefined, label.trim());
    setLink(invoice.url);

    setStep('writing');
    try {
      await writeUriToTag(invoice.url);
    } catch (e: any) {
      setStep('form');
      setError(e?.message ?? String(e));
      return;
    }

    // Tanpa nominal = stiker statis (pembeli isi nominal sendiri). Tidak perlu ditunggu.
    if (!invoice.request.amount) {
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
        setStep('paid');
      }
    } catch (e: any) {
      setStep('form');
      setError(e?.message ?? String(e));
    }
  }

  function reset() {
    cancelled.current = true;
    cancelNfc();
    setStep('form');
    setSignature(null);
    setLink('');
  }

  if (step === 'paid') {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Lunas ✓</Text>
        <Card>
          <Text style={styles.big}>{amount} USDC</Text>
          <Text style={styles.label} selectable>
            Tx: {signature}
          </Text>
        </Card>
        <Button title="Tagihan baru" onPress={reset} />
      </View>
    );
  }

  if (step !== 'form') {
    const message =
      step === 'writing'
        ? 'Tempelkan HP ke stiker NFC kosong untuk menulis tagihan…'
        : step === 'waiting'
          ? `Stiker siap. Menunggu pembeli membayar ${amount} USDC…`
          : 'Stiker statis sudah ditulis. Pembeli akan mengisi nominal sendiri.';
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>{label}</Text>
        <Card>
          <Text style={styles.value}>{message}</Text>
          {link ? (
            <Text style={styles.label} selectable>
              {link}
            </Text>
          ) : null}
        </Card>
        <Button title={step === 'static-written' ? 'Selesai' : 'Batal'} variant="secondary" onPress={reset} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Terima pembayaran</Text>
      <Text style={styles.label}>Alamat wallet merchant (penerima USDC)</Text>
      <TextInput
        style={styles.input}
        value={recipient}
        onChangeText={setRecipient}
        placeholder="Alamat Solana"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text style={styles.label}>Nama toko</Text>
      <TextInput style={styles.input} value={label} onChangeText={setLabel} />
      <Text style={styles.label}>
        Nominal USDC (kosongkan untuk stiker statis, maks. {USDC_DECIMALS} desimal)
      </Text>
      <TextInput
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder="4.50"
        placeholderTextColor={colors.muted}
      />
      <ErrorText message={error} />
      <Button title="Tulis ke stiker NFC" onPress={start} disabled={!recipient} />
    </View>
  );
}
