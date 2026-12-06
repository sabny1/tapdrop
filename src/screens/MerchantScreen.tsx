import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Pressable, Share, Text, TextInput, Vibration, View } from 'react-native';
import { Connection, PublicKey } from '@solana/web3.js';
import { useFocusEffect, useNavigation } from 'expo-router';
import { TabFooter, useScrollTopOn } from '../components/TabScreen';
import { LOCAL_CURRENCY, RPC_URL } from '../config';
import { usdcToLocal } from '../coingecko';
import { friendlyError } from '../errors';
import { createInvoice, waitForPayment } from '../merchant';
import { normalizeAmount } from '../solanaPay';
import { cancelNfc, isNfcCancelled, writeUriToTag } from '../nfc';
import { usePullToRefresh } from '../pullToRefresh';
import { useSession } from '../session';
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
  const { session } = useSession();
  const myAddress = session?.publicKey.toBase58() ?? null;
  // Penerima default: wallet merchant dari .env, kalau tidak diisi wallet yang sedang login.
  const [recipient, setRecipient] = useState(() => process.env.EXPO_PUBLIC_MERCHANT_WALLET || myAddress || '');
  const [editingRecipient, setEditingRecipient] = useState(() => !recipient);
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('Demo Coffee');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  // Stiker yang sedang ditulis tidak punya nominal (stiker statis): layar menulis tidak boleh menampilkan
  // nominal dari keypad, karena nominal itu tidak ikut ke stiker.
  const [staticSticker, setStaticSticker] = useState(false);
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
  // Halaman baru (tulis stiker, menunggu, lunas) mulai dari atas.
  useScrollTopOn(step);

  function changeRecipient(next: string) {
    setRecipient(next);
    // Alamat yang ditolak sudah diubah: error lamanya jangan tetap tampil di atas tombol.
    setError(null);
  }

  const localText =
    localRate && Number(amount) > 0
      ? `≈ ${(Number(amount) * localRate).toFixed(2)} ${LOCAL_CURRENCY.toUpperCase()}`
      : 'Enter the amount to charge';

  async function start(isStatic: boolean) {
    // "Make a static sticker" bisa ditekan selagi keyboard terbuka (mengedit wallet penerima), padahal
    // error-nya tampil di footer yang disembunyikan selama keyboard terbuka.
    Keyboard.dismiss();
    setError(null);
    let recipientKey: PublicKey;
    try {
      recipientKey = new PublicKey(recipient.trim());
    } catch {
      setEditingRecipient(true);
      setError('Invalid merchant wallet address.');
      return;
    }
    // Keypad bisa berisi "5." (desimal belum diketik); yang ditulis ke stiker harus "5", karena
    // "amount=5." ditolak aplikasi pembeli.
    const invoiceAmount = isStatic ? undefined : normalizeAmount(amount);
    const invoice = createInvoice(recipientKey, invoiceAmount, label.trim());
    // Layar menulis / menunggu / lunas menampilkan nominal yang benar-benar ada di link.
    if (invoiceAmount) setAmount(invoiceAmount);
    run.current += 1;
    const id = run.current;
    const stale = () => run.current !== id;
    setLink(invoice.url);
    setStaticSticker(isStatic);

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

  const reset = useCallback((clearAmount = false) => {
    run.current += 1; // hentikan tulis NFC / polling milik tagihan yang sedang berjalan
    cancelNfc();
    setStep('form');
    setSignature(null);
    setLink('');
    if (clearAmount) setAmount('');
  }, []);

  // Langkah terkini untuk listener di bawah (dibaca saat event, bukan saat render).
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  // Tombol back Android: batalkan / tutup tagihan yang sedang tampil, bukan keluar app.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const current = stepRef.current;
        if (current === 'form') return false;
        reset(current === 'paid');
        return true;
      });
      return () => sub.remove();
    }, [reset]),
  );

  // Pindah tab saat menulis stiker: batalkan penulisan NFC. Menunggu pembayaran tetap berjalan,
  // jadi pembayaran yang masuk tetap terlihat (dan bergetar) walau sedang di tab lain.
  const navigation = useNavigation();
  useEffect(
    () =>
      navigation.addListener('blur', () => {
        if (stepRef.current === 'writing') reset();
      }),
    [navigation, reset],
  );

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
        <TabFooter>
          <Button title="New invoice" onPress={() => reset(true)} />
        </TabFooter>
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
          {staticSticker ? (
            // Sesudah ditulis, keterangan "Static sticker ready" di atas sudah menjelaskannya.
            step === 'writing' ? <Text style={styles.label}>No amount · customers enter it when they tap</Text> : null
          ) : (
            <BigAmount value={amount} unit="USDC" size={40} />
          )}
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

        <TabFooter>
          <Button title={step === 'static-written' ? 'Done' : 'Cancel'} variant="secondary" onPress={() => reset()} />
        </TabFooter>
      </View>
    );
  }

  /* ---------------- Form tagihan + keypad ---------------- */
  return (
    <View style={styles.screen}>
      {/* Tanpa teks penjelasan kecil di bawah judul: busur portal di latar lewat tepat di sana dan
          membuatnya tidak terbaca. Langkahnya sudah jelas dari label nominal dan tombol tulis stiker. */}
      <Text style={[styles.heroLeft, { marginTop: 6 }]}>Accept payments</Text>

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
          <>
            <TextInput
              style={styles.input}
              value={recipient}
              onChangeText={changeRecipient}
              placeholder="Solana wallet address that receives USDC"
              placeholderTextColor={colors.faint}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {myAddress && recipient.trim() !== myAddress ? (
              <Chip label="Use my wallet" right={shortAddress(myAddress)} onPress={() => changeRecipient(myAddress)} />
            ) : null}
          </>
        )}

        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 6 }}>
          <BigAmount value={amount || '0'} unit="USDC" size={54} />
          <Text style={styles.label}>{localText}</Text>
        </View>

        <Keypad onKey={(k) => setAmount((v) => applyKey(v, k))} />
      </Card>

      <View style={{ flex: 1 }} />
      <Button
        title="Make a static sticker (no amount)"
        variant="ghost"
        onPress={() => start(true)}
        disabled={!recipient}
      />

      {/* Tombol utama (dan error-nya) tetap di atas tab bar, walau keypad mendorong isi ke bawah. */}
      <TabFooter>
        <ErrorBanner message={error} numberOfLines={3} />
        <Button
          title="Write invoice to NFC sticker"
          onPress={() => start(false)}
          disabled={!recipient || !(Number(amount) > 0)}
        />
      </TabFooter>
    </View>
  );
}
