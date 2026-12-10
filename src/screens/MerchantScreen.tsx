import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Pressable, Share, Text, TextInput, Vibration, View, type TextInputInstance } from 'react-native';
import { PublicKey } from '@solana/web3.js';
import { useFocusEffect, useNavigation } from 'expo-router';
import { TabFooter, useScrollTopOn } from '../components/TabScreen';
import { USDC_DECIMALS } from '../config';
import { useLocalRate } from '../coingecko';
import { friendlyError } from '../errors';
import { FEE_LABEL, amountCaption } from '../fee';
import { useRecordPayment } from '../historyNotes';
import { useNameField } from '../profile';
import { QrCode } from '../components/QrCode';
import { localAmount, localDecimals, localToUsdc } from '../money';
import { createInvoice, waitForPayment, type PaymentResult } from '../merchant';
import { notifyPayment } from '../notifications';
import { fromBaseUnits, normalizeAmount } from '../solanaPay';
import { cancelNfc, isNfcCancelled, writeUriToTag } from '../nfc';
import {
  isTapTerminalNfcOn,
  isTapTerminalSupported,
  onTapTerminalRead,
  startTapTerminal,
  stopTapTerminal,
} from '../../modules/tap-terminal';
import { usePullToRefresh } from '../pullToRefresh';
import { useConnection, useSession } from '../session';
import {
  Avatar,
  BigAmount,
  Button,
  Card,
  Chip,
  CoinGeckoCredit,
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
 * Cara tagihan sampai ke HP pembeli: HP ini sendiri jadi "mesin tap" (HCE), stiker NFC, atau cuma QR (NFC HP ini
 * mati). QR-nya sendiri tampil di semua jalur.
 */
type Via = 'phone' | 'sticker' | 'qr';
/** Tombol yang memulai tagihan: tagih lewat HP ini, tulis ke stiker, atau stiker tanpa nominal. */
type StartKind = 'phone' | 'sticker' | 'static';
/** Belum ada HP yang membaca tagihan setelah selama ini (ms): tampilkan tips menempelkan HP. */
const TAP_HINT_MS = 12000;
/** Harga yang diketik dalam mata uang lokal tidak ditagih dengan kurs yang lebih tua dari ini (ms). */
const MAX_RATE_AGE_MS = 5 * 60_000;
/** Selama harga diketik dalam mata uang lokal, kursnya dimuat ulang tiap sekian ms. */
const RATE_RELOAD_MS = 60_000;
const TAP_HINT =
  'Not reading? Hold the phones back to back for a second, both unlocked with NFC on. ' +
  'On Xiaomi, set NFC › Secure element position to HCE wallet.';

/**
 * Mode merchant. Di HP Android yang mendukung HCE, HP merchant sendiri jadi "mesin tap": pembeli
 * cukup menempelkan HP-nya ke HP merchant, tanpa stiker. Merchant juga bisa menulis tagihan ke
 * stiker NFC, atau tidak memakai mode ini sama sekali: cukup punya alamat wallet Solana dan stiker
 * berisi link Solana Pay. Pembayaran yang masuk terlihat secara real-time.
 */
export function MerchantScreen() {
  const connection = useConnection();
  const { session } = useSession();
  const myAddress = session?.publicKey.toBase58() ?? null;
  const record = useRecordPayment();
  // Penerima default: wallet yang sedang login. Merchant bisa menggantinya lewat Edit.
  const [recipient, setRecipient] = useState(() => myAddress ?? '');
  const [editingRecipient, setEditingRecipient] = useState(() => !recipient);
  // Yang diketik di keypad: USDC, atau mata uang lokal kalau `inLocal`.
  const [amount, setAmount] = useState('');
  const [inLocal, setInLocal] = useState(false);
  // Tagihan yang sedang tampil: nominal USDC yang ada di link, dan harga lokal yang diketik merchant (kalau ada).
  const [charged, setCharged] = useState('');
  const [chargedLocal, setChargedLocal] = useState('');
  // Nama toko = nama di Profile; diubah di sini juga tersimpan di sana.
  const { draft: label, setDraft: setLabel, save: saveLabel } = useNameField('Demo Coffee');
  // Note opsional untuk pembeli (mis. "Coffee Latte"); ikut di link tagihan sebagai message Solana Pay.
  const [note, setNote] = useState('');
  const noteInput = useRef<TextInputInstance>(null);
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  // Stiker yang sedang ditulis tidak punya nominal (stiker statis): layar menulis tidak boleh menampilkan
  // nominal dari keypad, karena nominal itu tidak ikut ke stiker.
  const [staticSticker, setStaticSticker] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  // Pembayaran yang melunasi tagihan: USDC yang diterima merchant dan fee Tapdrop-nya.
  const [paid, setPaid] = useState<PaymentResult | null>(null);
  const [via, setVia] = useState<Via>('sticker');
  // HP pembeli sudah menerima tagihan dari HP ini (mode mesin tap).
  const [tapped, setTapped] = useState(false);
  // HP ini bisa jadi mesin tap. Tidak berubah selama app berjalan.
  const [canTapPhone] = useState(isTapTerminalSupported);
  // Nomor tagihan yang sedang berjalan. Batal, tagihan baru, atau pindah tab menaikkan nomor ini,
  // sehingga tulis NFC dan polling milik tagihan lama berhenti dan tidak lagi mengubah layar.
  const run = useRef(0);

  // Kurs lokal (CoinGecko) dipakai bersama semua tab; tarik ke bawah di form memuat ulang.
  const { currency, localRate, rateAt, refreshRate } = useLocalRate();
  // Mata uang diganti di Profile: angka yang sudah diketik dalam mata uang lama tidak berlaku lagi.
  const [typedCurrency, setTypedCurrency] = useState(currency);
  if (typedCurrency !== currency) {
    setTypedCurrency(currency);
    if (inLocal) setAmount('');
  }

  useEffect(() => {
    return () => {
      run.current += 1;
      cancelNfc();
    };
  }, []);

  usePullToRefresh(step === 'form' ? refreshRate : null);
  const pricingInLocal = inLocal && step === 'form';
  useFocusEffect(
    useCallback(() => {
      if (!pricingInLocal) return;
      if (Date.now() - rateAt > RATE_RELOAD_MS) void refreshRate();
      const timer = setInterval(() => void refreshRate(), RATE_RELOAD_MS);
      return () => clearInterval(timer);
    }, [pricingInLocal, rateAt, refreshRate]),
  );
  // Halaman baru (tulis stiker, menunggu, lunas) mulai dari atas.
  useScrollTopOn(step);

  function changeRecipient(next: string) {
    setRecipient(next);
    // Alamat yang ditolak sudah diubah: error lamanya jangan tetap tampil di atas tombol.
    setError(null);
  }

  // Nominal USDC yang akan ditagih. Dari harga lokal: dihitung dengan kurs CoinGecko saat ini.
  const usdcValue = inLocal ? localToUsdc(amount, localRate) : amount;
  const hasAmount = Number(usdcValue) > 0;
  // Fee 1% dipotong dari bagian merchant, jadi dikasih tahu sebelum dia menagih (di baris ini), bukan baru di struk.
  const converted = !hasAmount
    ? null
    : inLocal
      ? `≈ ${usdcValue} USDC`
      : localRate
        ? `≈ ${localAmount(Number(amount) * localRate, currency)}`
        : null;
  const localText =
    inLocal && !localRate ? 'Waiting for the exchange rate…' : amountCaption(converted, recipient);
  const priceLabel = inLocal
    ? `${normalizeAmount(amount)} ${currency.toUpperCase()}`
    : `${normalizeAmount(amount)} USDC`;

  function switchUnit() {
    setInLocal((v) => !v);
    setAmount('');
    setError(null);
  }

  async function start(kind: StartKind) {
    // Tombol stiker bisa ditekan selagi keyboard terbuka (mengedit wallet penerima), padahal
    // error-nya tampil di footer yang disembunyikan selama keyboard terbuka.
    Keyboard.dismiss();
    setError(null);
    const isStatic = kind === 'static';
    let recipientKey: PublicKey;
    try {
      recipientKey = new PublicKey(recipient.trim());
    } catch {
      setEditingRecipient(true);
      setError('Invalid merchant wallet address.');
      return;
    }
    // Harga lokal dikonversi dengan kurs: kurs yang sudah lama (mis. HP offline) tidak dipakai menagih.
    if (!isStatic && inLocal && Date.now() - rateAt > MAX_RATE_AGE_MS) {
      void refreshRate();
      setError('The exchange rate is out of date. Check your connection and try again.');
      return;
    }
    // Keypad bisa berisi "5." (desimal belum diketik); yang ditulis ke stiker harus "5", karena
    // "amount=5." ditolak aplikasi pembeli.
    const invoiceAmount = isStatic ? undefined : normalizeAmount(usdcValue ?? '');
    const invoice = createInvoice(recipientKey, { amount: invoiceAmount, label, message: note });
    // Layar menulis / menunggu / lunas menampilkan nominal yang benar-benar ada di link.
    if (invoiceAmount) {
      setCharged(invoiceAmount);
      setChargedLocal(inLocal ? priceLabel : '');
      if (!inLocal) setAmount(invoiceAmount);
    }
    run.current += 1;
    const id = run.current;
    const stale = () => run.current !== id;
    setLink(invoice.url);
    setStaticSticker(isStatic);
    // NFC HP ini mati (atau tidak bisa jadi terminal): tagihannya tetap jalan lewat QR di layar.
    const nextVia: Via = kind !== 'phone' ? 'sticker' : canTapPhone && isTapTerminalNfcOn() ? 'phone' : 'qr';
    setVia(nextVia);
    setTapped(false);

    if (nextVia === 'sticker') {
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
    }

    // Lewat HP ini: tagihannya ditawarkan selama langkah menunggu (efek mesin tap di bawah). QR-nya
    // tampil di semua jalur.
    setStep('waiting');
    try {
      const result = await waitForPayment(connection, invoice.request, invoice.reference, stale);
      if (result && !stale()) {
        setSignature(result.signature);
        setPaid(result);
        Vibration.vibrate([0, 30, 60, 30]);
        setStep('paid');
        void notifyPayment({
          kind: 'received',
          // Yang benar-benar masuk: harga dikurangi fee Tapdrop kalau pembelinya membayar lewat Tapdrop.
          amount: fromBaseUnits(result.receivedUnits, USDC_DECIMALS),
          store: label.trim(),
          note: invoice.request.message,
          signature: result.signature,
        });
        // Label dan note tagihan dicatat untuk tab History, lalu riwayatnya dimuat ulang supaya bayaran ini
        // langsung terlihat di sana.
        void record(result.signature, { label: label.trim() || undefined, message: invoice.request.message });
      }
    } catch (e: any) {
      if (stale()) return;
      setStep('form');
      setError(friendlyError(e));
    }
  }

  // clearCharge: tagihan baru (New invoice / back di layar lunas) mengosongkan nominal dan note-nya; Cancel
  // membiarkan keduanya supaya tagihan yang sama bisa langsung dicoba lagi.
  const reset = useCallback((clearCharge = false) => {
    run.current += 1; // hentikan tulis NFC / polling milik tagihan yang sedang berjalan
    // Hanya sesi tulis milik tab ini: scan yang baru ditekan di tab Pay (saat pindah tab) tidak ikut batal.
    cancelNfc('write');
    setStep('form');
    setSignature(null);
    setPaid(null);
    setLink('');
    if (clearCharge) {
      setAmount('');
      setNote('');
    }
  }, []);

  // Mesin tap: selama menunggu pembayaran lewat HP ini dan tab Receive terbuka, HP ini menjawab
  // seperti stiker berisi tagihannya. Lunas, batal, tagihan baru, atau pindah tab: berhenti (kembali
  // ke tab ini: ditawarkan lagi). Selama app tidak di depan, modul native-nya sendiri tidak menjawab.
  const offering = step === 'waiting' && via === 'phone' ? link : null;
  // Tagihan yang sudah TAP_HINT_MS ditawarkan tanpa ada HP yang membacanya (tips ditampilkan untuknya).
  // Dihitung sejak tagihan (kembali) ditawarkan: waktu di tab lain tidak ikut dihitung.
  const [slowOffer, setSlowOffer] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!offering) return;
      let active = true;
      const stopListening = onTapTerminalRead(() => {
        if (!active) return;
        setTapped(true);
        Vibration.vibrate(30);
      });
      startTapTerminal(offering).catch((e) => {
        if (!active) return;
        reset();
        setError(friendlyError(e));
      });
      const hintTimer = setTimeout(() => {
        if (active) setSlowOffer(offering);
      }, TAP_HINT_MS);
      return () => {
        active = false;
        clearTimeout(hintTimer);
        // Dihapus saat tab sudah tersembunyi: saat kembali, tab tidak sempat tampil dengan tips lama
        // lalu bergeser waktu tipsnya hilang. Hitungan TAP_HINT_MS mulai lagi saat fokus.
        setSlowOffer(null);
        stopListening();
        void stopTapTerminal();
      };
    }, [offering, reset]),
  );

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

  // Note yang ada di link tagihan (createInvoice merapikannya dengan cara yang sama).
  const noteText = note.trim();

  /* ---------------- Lunas ---------------- */
  if (step === 'paid') {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <SuccessMark />
          <Text style={styles.hero}>Payment received</Text>
          <Text style={{ color: colors.text, fontSize: 44, fontWeight: '700', letterSpacing: -1.2 }}>
            +{paid ? fromBaseUnits(paid.receivedUnits, USDC_DECIMALS) : charged}{' '}
            <Text style={{ fontSize: 18, color: colors.muted }}>USDC</Text>
          </Text>
        </View>
        <Card style={{ gap: 12 }}>
          <Row label="Store" value={label} />
          {noteText ? <Row label="Note" value={noteText} /> : null}
          {chargedLocal ? <Row label="Price" value={chargedLocal} /> : null}
          {paid && paid.feeUnits > 0n ? (
            <>
              {/* Fee 1% ditanggung merchant: pembeli membayar harga penuh, yang masuk ke sini 99%-nya. */}
              <Row label="Charged" value={`${charged} USDC`} />
              <Row label={FEE_LABEL} value={`${fromBaseUnits(paid.feeUnits, USDC_DECIMALS)} USDC`} />
            </>
          ) : null}
          <Divider />
          <Row label="Transaction" value={signature ? shortAddress(signature) : '-'} />
        </Card>
        {chargedLocal ? <CoinGeckoCredit /> : null}
        <TabFooter>
          <Button title="New invoice" onPress={() => reset(true)} />
        </TabFooter>
      </View>
    );
  }

  /* ---------------- Menulis / menunggu ---------------- */
  if (step !== 'form') {
    const byPhone = step === 'waiting' && via === 'phone';
    const title =
      step === 'writing'
        ? 'Hold phone to sticker'
        : byPhone
          ? tapped
            ? 'Invoice sent'
            : 'Ready to tap'
          : step === 'waiting'
            ? via === 'qr'
              ? 'Scan to pay'
              : 'Waiting for payment'
            : 'Static sticker ready';
    const sub =
      step === 'writing'
        ? 'Hold the back of your phone to a blank NFC sticker'
        : byPhone
          ? tapped
            ? 'Waiting for the customer to approve in their wallet'
            : 'Customer taps the back of this phone, or scans the code'
          : step === 'waiting'
            ? via === 'qr'
              ? 'NFC is off, so ask the customer to scan the code'
              : 'Customer taps the sticker, or scans the code'
            : 'Customers enter the amount themselves when they tap';
    return (
      <View style={styles.screen}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar label={label} size={36} />
          <Text style={[styles.value, { flex: 1 }]}>{label}</Text>
          {step === 'waiting' && <Chip label="● Live" filled />}
        </View>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          {/* Begitu QR-nya tampil, cukup teks: lingkaran NFC yang besar mendorong kodenya keluar layar. */}
          {step === 'writing' ? (
            <TapTarget active={false} label={title} sublabel={sub} size={124} />
          ) : (
            <>
              <Text style={[styles.title, { textAlign: 'center' }]}>{title}</Text>
              <Text style={[styles.subtitle, { textAlign: 'center' }]}>{sub}</Text>
            </>
          )}
          {staticSticker ? (
            // Sesudah ditulis, keterangan "Static sticker ready" di atas sudah menjelaskannya.
            step === 'writing' ? <Text style={styles.label}>No amount · customers enter it when they tap</Text> : null
          ) : (
            <BigAmount value={charged} unit="USDC" size={40} />
          )}
          {!staticSticker && chargedLocal ? (
            <>
              <Text style={styles.label}>Price {chargedLocal}</Text>
              <CoinGeckoCredit />
            </>
          ) : null}
          {noteText ? (
            <Text style={[styles.label, { textAlign: 'center' }]} numberOfLines={2}>
              ✎  {noteText}
            </Text>
          ) : null}
          {byPhone && !tapped && slowOffer === offering ? (
            <Text style={[styles.label, { textAlign: 'center', marginTop: 6 }]}>
              {TAP_HINT}
            </Text>
          ) : null}
        </View>

        {/* Jalur kedua di samping NFC: link yang sama sebagai QR (stiker yang sedang ditulis belum perlu). */}
        {link && step !== 'writing' ? (
          <View style={{ alignItems: 'center', gap: 10, paddingBottom: 8 }}>
            <QrCode value={link} size={188} />
            <Chip
              label="Share / copy link"
              style={{ alignSelf: 'center' }}
              onPress={() => Share.share({ message: link }).catch(() => {})}
            />
          </View>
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
          membuatnya tidak terbaca. Langkahnya sudah jelas dari label nominal dan tombol tagih. */}
      <Text style={[styles.heroLeft, { marginTop: 6 }]}>Accept payments</Text>

      {/* Jarak dan ukuran di kartu ini dijaga supaya baris keypad terakhir masih kelihatan di HP 360x800 dp
          dengan navigasi 3 tombol, tanpa scroll. */}
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar label={label} />
          <View style={{ flex: 1 }}>
            <TextInput
              value={label}
              onChangeText={setLabel}
              onEndEditing={saveLabel}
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
            {/* Note opsional (muncul sebagai ✎ di layar Pay pembeli), satu baris di bawah "Funds go to".
                Barisnya pendek, jadi area tekannya diperluas ke celah kartu di bawahnya: menekan di sana
                memfokuskan input. accessible={false} supaya TalkBack tetap membaca input "Note" sendiri. */}
            <Pressable
              onPress={() => noteInput.current?.focus()}
              hitSlop={{ bottom: 12 }}
              accessible={false}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Text style={styles.label} importantForAccessibility="no">
                ✎
              </Text>
              <TextInput
                ref={noteInput}
                value={note}
                onChangeText={setNote}
                maxLength={60}
                placeholder="Add a note (e.g. Coffee Latte)"
                placeholderTextColor={colors.faint}
                accessibilityLabel="Note"
                returnKeyType="done"
                style={{ flex: 1, color: colors.text, fontSize: 13, padding: 0 }}
              />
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

        <View style={{ alignItems: 'center', gap: 4 }}>
          {/* Ditekan: harga diketik dalam USDC atau dalam mata uang lokal. */}
          <Pressable
            onPress={switchUnit}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Type the price in ${inLocal ? 'USDC' : currency.toUpperCase()}`}
          >
            <BigAmount value={amount || '0'} unit={`${inLocal ? currency.toUpperCase() : 'USDC'} ⇄`} />
          </Pressable>
          <Text style={styles.label}>{localText}</Text>
          {/* Tidak ikut muncul-hilang dengan nominal: keypad di bawahnya akan bergeser saat mengetik. */}
          {localRate ? <CoinGeckoCredit /> : null}
        </View>

        <Keypad onKey={(k) => setAmount((v) => applyKey(v, k, inLocal ? localDecimals(currency) : 6))} />
      </Card>

      <View style={{ flex: 1 }} />
      {/* Tombol utama menagih lewat NFC HP ini dan QR; stiker jadi pilihan kedua. */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          title="Write to sticker"
          variant="ghost"
          style={{ flex: 1 }}
          onPress={() => start('sticker')}
          disabled={!recipient || !hasAmount}
        />
        <Button
          title="Static sticker"
          variant="ghost"
          style={{ flex: 1 }}
          onPress={() => start('static')}
          disabled={!recipient}
        />
      </View>

      {/* Tombol utama (dan error-nya) tetap di atas tab bar, walau keypad mendorong isi ke bawah. */}
      <TabFooter>
        <ErrorBanner message={error} numberOfLines={3} />
        <Button
          title={hasAmount ? `Charge ${priceLabel}` : 'Charge'}
          onPress={() => start('phone')}
          disabled={!recipient || !hasAmount}
        />
      </TabFooter>
    </View>
  );
}
