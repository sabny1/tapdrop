import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Linking, Pressable, ScrollView, Text, TextInput, Vibration, View } from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { QrScanner } from '../components/QrScanner';
import { TabFooter, useScrollTopOn } from '../components/TabScreen';
import { TokenLogo } from '../components/TokenLogo';
import { CLUSTER, SWAP_ENABLED, USDC_MINT } from '../config';
import { EMPTY_WALLET } from '../networkText';
import { useLocalRate } from '../coingecko';
import { localMoney } from '../money';
import { friendlyError, requoteFailedMessage } from '../errors';
import { useRecordPayment } from '../historyNotes';
import { cancelNfc, holdReaderMode, isNfcCancelled, readUriFromTag } from '../nfc';
import { notifyPayment } from '../notifications';
import {
  PaymentPlan,
  WalletToken,
  assertPayableRequest,
  buildPaymentTransaction,
  confirmPayment,
  isRouteTooLarge,
  preparePayment,
} from '../payment';
import { TransferRequest, normalizeAmount, parseTransferRequest } from '../solanaPay';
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
  ListRow,
  LogoBadge,
  Notice,
  Row,
  SectionLabel,
  SuccessMark,
  TapTarget,
  applyKey,
  colors,
  shortAddress,
  styles,
} from '../ui';

type Step = 'home' | 'scanning' | 'qr' | 'review' | 'sending' | 'done';

const TOKEN_COLORS = ['#2B2B31', '#5B3FBF', '#1F5FA8', '#B86B12', '#1E7F46'];
const PAYS_SELF = 'This sticker pays your own wallet, so no money would move. Use a different wallet to pay it.';

const fmt = (v: number, digits = 2) => v.toLocaleString('en-US', { maximumFractionDigits: digits });

export function BuyerScreen() {
  const connection = useConnection();
  // Wallet dan saldonya milik sesi login (dipakai bersama tab Profile).
  const { session, tokens: loadedTokens, balanceError, refreshBalances, signAndSend } = useSession();
  const wallet = session?.publicKey ?? null;
  const record = useRecordPayment();
  const tokens = useMemo<WalletToken[]>(() => loadedTokens ?? [], [loadedTokens]);

  const [step, setStep] = useState<Step>('home');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingBalance, setCheckingBalance] = useState(false);

  const [request, setRequest] = useState<TransferRequest | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [showTestInput, setShowTestInput] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [selected, setSelected] = useState<WalletToken | null>(null);
  const [plan, setPlan] = useState<PaymentPlan | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const { currency, localRate, refreshRate } = useLocalRate();

  useEffect(() => cancelNfc, []);
  // Selama tab Pay terbuka HP ini tetap di reader mode NFC, juga sesudah stiker / HP merchant
  // terbaca, supaya Android tidak membacanya ulang lalu membuka link-nya di app lain (lihat nfc.ts).
  useFocusEffect(useCallback(() => holdReaderMode(), []));

  const usdcMint = USDC_MINT.toBase58();
  const usdcBalance = tokens.find((t) => t.mint === usdcMint)?.uiAmount ?? 0;
  const otherTokens = tokens.filter((t) => t.mint !== usdcMint);
  // Keypad bisa berisi "5." selagi desimalnya diketik (ditampilkan apa adanya), tapi yang dibayar,
  // ditampilkan di tombol, dan dicocokkan dengan rencana bayar selalu "5": "5." ditolak toBaseUnits.
  const typedAmount = request?.amount ?? customAmount;
  const amount = normalizeAmount(typedAmount);
  // Rencana bayar hanya berlaku untuk tagihan, nominal, dan token yang dipilih saat ia dihitung.
  // Pengaman kedua di samping chooseRun: rencana lama tidak pernah ditampilkan atau dibayar.
  const livePlan =
    plan && plan.request === request && plan.amount === amount && plan.payWith.mint === selected?.mint ? plan : null;
  // Stiker yang membayar ke wallet yang sedang login: transfer ke akun yang sama tidak memindahkan
  // uang, dan tab Receive tidak akan pernah melihatnya masuk.
  const paysSelf = !!request && !!wallet && request.recipient.equals(wallet);
  // Penerima di layar sukses dan di notifikasinya: nama toko dari tagihan, atau alamatnya kalau tanpa nama.
  const payee = request ? (request.label ?? shortAddress(request.recipient.toBase58())) : 'merchant';
  const toLocal = (v: number) => (localRate ? localMoney(v, localRate, currency) : null);

  // Naik setiap pembayaran dimulai atau dibatalkan; pay() yang sudah tidak berlaku berhenti diam-diam.
  const payRun = useRef(0);
  // Naik setiap token dipilih, nominal diubah, stiker baru diterima, atau batal: hasil choose()
  // yang sudah tidak berlaku (berhasil maupun gagal) dibuang.
  const chooseRun = useRef(0);
  // Naik setiap scan dimulai atau ditinggalkan (Cancel, back, pindah tab): hasil scan lama yang datang
  // belakangan (mis. batal yang tertahan penutupan sesi NFC sebelumnya) tidak mengubah layar lagi.
  const scanRun = useRef(0);
  useEffect(() => {
    const runs = payRun;
    return () => {
      runs.current++;
    };
  }, []);

  // Tarik ke bawah di beranda: muat ulang saldo dan kurs.
  const refreshAll = useCallback(async () => {
    setError(null);
    await Promise.all([refreshRate(), refreshBalances()]);
  }, [refreshRate, refreshBalances]);
  usePullToRefresh(step === 'home' ? refreshAll : null);
  // Halaman baru mulai dari atas (beranda yang sempat digulir tidak menyembunyikan "Cancel").
  // Menunggu wallet masih halaman konfirmasi yang sama, jadi posisinya dibiarkan.
  useScrollTopOn(step === 'sending' ? 'review' : step);

  const reset = useCallback(() => {
    payRun.current++;
    chooseRun.current++;
    setBusy(false);
    setStep('home');
    setError(null);
    setRequest(null);
    setPlan(null);
    setSelected(null);
    setCustomAmount('');
    setSignature(null);
    refreshBalances();
  }, [refreshBalances]);

  // Langkah terkini untuk listener di bawah (dibaca saat event, bukan saat render).
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  // Tombol back Android: dari scan / konfirmasi / selesai kembali ke beranda, bukan keluar app.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const current = stepRef.current;
        if (current === 'home') return false;
        // Wallet sudah diminta tanda tangan: pembayaran tidak bisa dibatalkan lagi.
        if (current === 'sending') return true;
        if (current === 'scanning') {
          scanRun.current++;
          cancelNfc();
        }
        reset();
        return true;
      });
      return () => sub.remove();
    }, [reset]),
  );

  // Pindah tab saat sedang scan: matikan NFC / kamera dan kembali ke beranda (konfirmasi tetap disimpan).
  const navigation = useNavigation();
  useEffect(
    () =>
      navigation.addListener('blur', () => {
        if (stepRef.current === 'qr') setStep('home');
        if (stepRef.current !== 'scanning') return;
        scanRun.current++;
        // Hanya sesi baca milik tab ini: stiker yang baru mulai ditulis di tab Receive tidak ikut batal.
        cancelNfc('read');
        setStep('home');
      }),
    [navigation],
  );

  function acceptLink(url: string) {
    const next = parseTransferRequest(url);
    // Link yang tidak bisa dibayar sebagai USDC (minta SOL, token lain, atau USDC jaringan lain) ditolak
    // di sini: error-nya tampil di beranda, bukan sebagai tagihan USDC yang baru gagal setelah token dipilih.
    assertPayableRequest(next);
    setRequest(next);
    // Kolom link ditutup tiap meninggalkan beranda: kalau tetap terbuka, kembali ke beranda
    // memasangnya ulang dan autoFocus-nya membuka keyboard tanpa diminta.
    setShowTestInput(false);
    chooseRun.current++;
    setBusy(false);
    setPlan(null);
    setSelected(null);
    setStep('review');
  }

  // Link solana: yang ditempel di beranda (tes tanpa stiker).
  function submitLink() {
    if (!manualLink) return;
    // Error-nya tampil di footer, yang disembunyikan selama keyboard terbuka ("Use this link" bisa
    // ditekan dengan keyboard masih terbuka). Tombol "Go" di keyboard sudah menutupnya sendiri.
    Keyboard.dismiss();
    try {
      setError(null);
      acceptLink(manualLink);
    } catch (e: any) {
      setError(friendlyError(e));
    }
  }

  async function scan() {
    const run = ++scanRun.current;
    setError(null);
    setShowTestInput(false); // lihat acceptLink
    setStep('scanning');
    try {
      const url = await readUriFromTag();
      if (run !== scanRun.current) return;
      acceptLink(url);
      Vibration.vibrate(40);
    } catch (e: any) {
      if (run !== scanRun.current) return;
      setStep('home');
      // Batal bukan kegagalan: cukup kembali ke beranda tanpa pesan error.
      if (!isNfcCancelled(e)) setError(friendlyError(e));
    }
  }

  // Jalur kedua di samping tap NFC: baca QR tagihan dengan kamera.
  function openQr() {
    scanRun.current++; // hasil scan NFC yang masih jalan diabaikan
    cancelNfc('read');
    setError(null);
    setShowTestInput(false); // lihat acceptLink
    setStep('qr');
  }

  function onQr(data: string) {
    try {
      acceptLink(data);
      Vibration.vibrate(40);
    } catch (e: any) {
      setStep('home');
      setError(friendlyError(e));
    }
  }

  async function checkBalance() {
    setCheckingBalance(true);
    try {
      await refreshBalances();
    } finally {
      setCheckingBalance(false);
    }
  }

  async function choose(token: WalletToken) {
    if (!request || !wallet || paysSelf) return;
    const run = ++chooseRun.current;
    const stale = () => run !== chooseRun.current;
    setSelected(token);
    setPlan(null);
    setError(null);
    setBusy(true);
    try {
      const next = await preparePayment(request, token, wallet, amount);
      if (!stale()) setPlan(next);
    } catch (e: any) {
      if (!stale()) setError(friendlyError(e));
    } finally {
      if (!stale()) setBusy(false);
    }
  }

  /**
   * Setelah pembayaran swap gagal (mis. harga lewat batas slippage), quote lamanya jangan dipakai lagi: ambil quote
   * baru biar "Max ... spent" di layar sudah harga terkini sebelum Pay ditekan lagi. Pesan error pembayarannya
   * (`payError`) tetap tampil, juga kalau quote barunya gagal dimuat; Pay mati selama quote baru dimuat.
   */
  async function requote(old: PaymentPlan, payError: string) {
    if (!wallet) return;
    const run = ++chooseRun.current;
    const stale = () => run !== chooseRun.current;
    setPlan(null);
    setBusy(true);
    try {
      const next = await preparePayment(old.request, old.payWith, wallet, old.amount);
      if (!stale()) setPlan(next);
    } catch {
      if (!stale()) setError(requoteFailedMessage(payError, old.payWith.symbol));
    } finally {
      if (!stale()) setBusy(false);
    }
  }

  async function pay() {
    if (!livePlan || !wallet || paysSelf) return;
    const run = ++payRun.current;
    // true kalau pembayaran ini sudah dibatalkan (Cancel/Done) atau layar sudah ditutup.
    const stale = () => run !== payRun.current;
    setError(null);
    setStep('sending');
    try {
      const { transaction, blockhash, lastValidBlockHeight, minContextSlot } =
        await buildPaymentTransaction(connection, livePlan, wallet);
      if (stale()) return; // batal sebelum wallet dibuka
      const sig = await signAndSend(transaction, minContextSlot);
      if (stale()) return;
      try {
        // Transaksi yang masuk ke jaringan tapi gagal dilempar sebagai error: layar sukses dan notifikasinya
        // tidak pernah muncul untuk pembayaran yang tidak memindahkan USDC.
        await confirmPayment(connection, { signature: sig, blockhash, lastValidBlockHeight });
      } finally {
        // Nama toko dan note tagihan dicatat untuk tab History (juga kalau pembayarannya gagal di jaringan:
        // barisnya tetap bernama toko), lalu riwayatnya dimuat ulang supaya pembayaran ini langsung terlihat.
        void record(sig, {
          label: request?.label,
          message: request?.message,
          paidWith: livePlan.payWith.symbol !== 'USDC' ? livePlan.payWith.symbol : undefined,
        });
      }
      if (stale()) return;
      setSignature(sig);
      Vibration.vibrate([0, 30, 60, 30]);
      setStep('done');
      void notifyPayment({
        kind: 'sent',
        amount,
        to: payee,
        note: request?.message,
        paidWith: livePlan.payWith.symbol,
        signature: sig,
      });
    } catch (e: any) {
      if (stale()) return;
      setStep('review');
      const message = friendlyError(e);
      setError(message);
      // Rute swap yang kebesaran tetap kebesaran walau di-quote ulang: Pay dimatikan sampai pembeli memilih token lagi.
      if (isRouteTooLarge(e)) setPlan(null);
      else if (livePlan.quote) void requote(livePlan, message);
    }
  }

  /* ---------------- Selesai ---------------- */
  if (step === 'done') {
    const explorer = `https://explorer.solana.com/tx/${signature}${CLUSTER === 'devnet' ? '?cluster=devnet' : ''}`;
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <SuccessMark />
          <Text style={styles.hero}>Payment successful</Text>
          <Text style={[styles.subtitle, { textAlign: 'center' }]}>
            to {payee}
          </Text>
        </View>
        <Card style={{ padding: 20, gap: 14 }}>
          <BigAmount value={amount} unit="USDC" size={44} />
          {toLocal(Number(amount)) && (
            <>
              <Text style={[styles.label, { textAlign: 'center' }]}>{toLocal(Number(amount))}</Text>
              <CoinGeckoCredit />
            </>
          )}
          <Divider />
          {request?.message ? <Row label="Note" value={request.message} /> : null}
          <Row label="Paid with" value={(livePlan?.payWith ?? selected)?.symbol ?? 'USDC'} />
          <Row label="Transaction" value={signature ? shortAddress(signature) : '-'} />
          <Pressable onPress={() => Linking.openURL(explorer)}>
            <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', marginTop: 2 }}>
              View on Solana Explorer ↗
            </Text>
          </Pressable>
        </Card>
        <TabFooter>
          <Button title="Done" onPress={reset} />
        </TabFooter>
      </View>
    );
  }

  /* ---------------- Review & bayar ---------------- */
  if (step === 'review' || step === 'sending') {
    const merchantName = request?.label ?? 'Merchant';
    const needsAmount = !request?.amount;
    // Tombol bayar selalu terlihat (tetap di atas tab bar), sedangkan penjelasan dan pilihan token bisa
    // ada di bawah layar; jadi judulnya sekalian menyebut kenapa belum bisa bayar / langkah berikutnya.
    const payTitle = (() => {
      if (step === 'sending') return 'Waiting for wallet approval…';
      if (paysSelf) return 'Can’t pay your own wallet';
      if (!balanceError && loadedTokens === null) return 'Loading your balance…';
      if (!balanceError && loadedTokens?.length === 0) return 'Wallet is empty';
      if (!(Number(amount) > 0)) return 'Enter an amount';
      if (tokens.length > 0 && !selected) return 'Choose a token to pay with';
      return `Pay ${amount} USDC`;
    })();
    return (
      <View style={styles.screen}>
        {/* Setelah wallet diminta tanda tangan, pembayaran tidak bisa dibatalkan lagi. */}
        <Pressable
          onPress={reset}
          disabled={step === 'sending'}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityState={{ disabled: step === 'sending' }}
          style={{ alignSelf: 'flex-start', opacity: step === 'sending' ? 0.4 : 1 }}
        >
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>‹  Cancel</Text>
        </Pressable>

        <Text style={styles.heroLeft}>Confirm payment</Text>

        <Card style={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar label={merchantName} />
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>{merchantName}</Text>
              <Text style={styles.label}>{request ? shortAddress(request.recipient.toBase58()) : ''}</Text>
            </View>
            <Chip label="USDC" />
          </View>

          <View style={{ alignItems: 'center', gap: 4, paddingVertical: 6 }}>
            <BigAmount value={typedAmount || '0'} unit="USDC" />
            <Text style={styles.label}>
              {[toLocal(Number(amount || 0)), loadedTokens ? `Balance ${fmt(usdcBalance)} USDC` : null]
                .filter(Boolean)
                .join('  ·  ')}
            </Text>
            {/* Kurs lokal, dan (di mainnet) cek likuiditas token non-USDC beserta pesan penolakannya,
                datang dari CoinGecko. Di mainnet kreditnya selalu tampil: tidak muncul-hilang mengikuti
                token yang dipilih, yang membuat keypad di bawahnya bergeser. */}
            {localRate || SWAP_ENABLED ? <CoinGeckoCredit /> : null}
          </View>

          {request?.message ? (
            <View style={[styles.input, { paddingVertical: 10 }]}>
              <Text style={styles.label}>✎  {request.message}</Text>
            </View>
          ) : null}

          {/* Bayar ke wallet sendiri: keypad tidak berguna, dan tanpanya penjelasannya tepat di bawah kartu. */}
          {needsAmount && !paysSelf && (
            <Keypad
              onKey={(k) => {
                if (step === 'sending') return;
                chooseRun.current++; // cek harga token untuk nominal lama dibuang
                setBusy(false);
                setCustomAmount((v) => applyKey(v, k));
                setPlan(null);
                setSelected(null);
                setError(null); // penolakan token tadi untuk nominal lama
              }}
            />
          )}
        </Card>

        {paysSelf ? (
          <Notice message={PAYS_SELF} />
        ) : loadedTokens === null ? (
          balanceError ? (
            <Button title="Check balance again" variant="secondary" onPress={checkBalance} loading={checkingBalance} />
          ) : (
            <Text style={styles.label}>Loading your balance…</Text>
          )
        ) : tokens.length === 0 ? (
          <>
            {/* Cek ulang gagal: tampilkan error-nya (di bawah), bukan "wallet kosong" lagi. */}
            {!balanceError && <Notice message={EMPTY_WALLET} />}
            <Button title="Check balance again" variant="secondary" onPress={checkBalance} loading={checkingBalance} />
          </>
        ) : (
          <>
            <SectionLabel>Pay with</SectionLabel>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              // Default ScrollView flexGrow: 1 membuat kartu token ikut memanjang mengisi layar.
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ gap: 10 }}
            >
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
                    <TokenLogo uri={null} symbol={t.symbol} size={34} fallbackColor={TOKEN_COLORS[i % TOKEN_COLORS.length]} />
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

        {busy && selected && <Text style={styles.label}>Checking {selected.symbol} liquidity & price…</Text>}

        {livePlan && (
          <Card style={{ gap: 10 }}>
            {/* Fee 1% Tapdrop ditanggung merchant dan tidak ditulis ke pembeli: pembeli cukup melihat harga yang
                dibayarnya, seperti MDR QRIS. Pembagiannya (99% merchant, 1% Tapdrop) terjadi sendiri di transaksi. */}
            <Row label="Total" value={`${livePlan.amount} USDC`} strong />
            {livePlan.quote ? (
              <>
                <Row label={`Max ${livePlan.payWith.symbol} spent`} value={livePlan.maxInputUi.toFixed(6)} />
                <Row label="Price impact" value={`${((livePlan.priceImpact ?? 0) * 100).toFixed(2)}%`} />
                <Chip label="✓ Liquidity check passed" />
                <CoinGeckoCredit style={{ alignSelf: 'flex-start' }} />
              </>
            ) : (
              <Row label="Swap" value="Not needed" />
            )}
          </Card>
        )}

        {/* Error ikut di atas tombol: gagal bayar tetap terlihat walau halamannya sedang digulir. */}
        <TabFooter>
          <ErrorBanner message={error ?? (tokens.length === 0 && !paysSelf ? balanceError : null)} numberOfLines={3} />
          <Button title={payTitle} onPress={pay} disabled={!livePlan || busy || paysSelf} loading={step === 'sending'} />
        </TabFooter>
      </View>
    );
  }

  /* ---------------- Scan QR ---------------- */
  if (step === 'qr') {
    return (
      <View style={styles.screen}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
          <Text style={[styles.hero, { textAlign: 'center' }]}>Scan to pay</Text>
          <QrScanner
            onScanned={onQr}
            onError={(message) => {
              setStep('home');
              setError(message);
            }}
          />
          <Text style={[styles.subtitle, { textAlign: 'center' }]}>
            Point the camera at the code on the merchant’s phone
          </Text>
        </View>
        <TabFooter>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="ghost" style={{ flex: 1 }} onPress={() => setStep('home')} />
            <Button title="Tap to pay instead" variant="secondary" style={{ flex: 1 }} onPress={scan} />
          </View>
        </TabFooter>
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
            label="Hold near the merchant"
            sublabel="Hold the back of your phone to the merchant’s phone or NFC sticker"
          />
        </View>
        <TabFooter>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Cancel"
              variant="ghost"
              style={{ flex: 1 }}
              onPress={() => {
                scanRun.current++;
                cancelNfc();
                setStep('home');
              }}
            />
            <Button title="Scan QR instead" variant="secondary" style={{ flex: 1 }} onPress={openQr} />
          </View>
        </TabFooter>
      </View>
    );
  }

  /* ---------------- Beranda ---------------- */
  const loading = loadedTokens === null;
  return (
    <View style={styles.screen}>
      <View style={{ alignItems: 'center', gap: 18, marginTop: 14, marginBottom: 6 }}>
        <LogoBadge size={60} />
        <Text style={styles.hero}>Pay with any{'\n'}token, in just{'\n'}one tap.</Text>
        <Text style={[styles.subtitle, { textAlign: 'center', maxWidth: 310 }]}>
          Merchants get USDC instantly. You can pay with SOL, JUP, BONK, and more.
        </Text>
      </View>

      <Card style={{ padding: 8, gap: 2 }}>
        <ListRow
          highlight
          icon="usdc"
          logo={<TokenLogo uri={null} symbol="USDC" size={38} />}
          title="USDC balance"
          subtitle={toLocal(usdcBalance) ?? `Network: ${CLUSTER}`}
          value={loading ? '…' : fmt(usdcBalance)}
        />
        <ListRow
          icon="net"
          title="Nearby merchants"
          subtitle="Find stores that take Tapdrop"
          chevron
          onPress={() => router.push('/stores')}
        />
        <ListRow
          icon="wallet"
          title="Wallet"
          value={wallet ? shortAddress(wallet.toBase58()) : '—'}
          chevron
          onPress={() => router.navigate('/profile')}
        />
        <ListRow
          icon="coins"
          title="Other tokens"
          value={loading ? '…' : `${otherTokens.length} token${otherTokens.length === 1 ? '' : 's'}`}
          chevron
          onPress={() => router.push('/assets')}
        />
        <ListRow
          icon="link"
          title="No sticker yet?"
          subtitle="Paste a solana: link to test"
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
              onChangeText={(text) => {
                setManualLink(text);
                // Link yang ditolak sudah diubah: error lamanya jangan tetap tampil di atas tombol.
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              // Langsung siap ditempel. Keyboard yang muncul juga menggulir kolom ini ke atasnya; tanpa
              // itu kolomnya tersembunyi di balik tombol "Tap to pay" yang tetap di bawah.
              autoFocus
              // Tombol di bawahnya tertutup keyboard; "Go" di keyboard langsung memakai link-nya.
              returnKeyType="go"
              onSubmitEditing={submitLink}
            />
            <Button title="Use this link" variant="secondary" disabled={!manualLink} onPress={submitLink} />
          </View>
        )}
      </Card>
      {/* Kurs lokal di baris saldo USDC berasal dari CoinGecko. */}
      {localRate ? <CoinGeckoCredit /> : null}

      {/* Pesan status ikut di atas tombol, bukan di ujung isi yang bisa jatuh di bawah layar. */}
      <TabFooter>
        {error || balanceError ? (
          <ErrorBanner message={error ?? balanceError} numberOfLines={3} />
        ) : loadedTokens?.length === 0 ? (
          <Notice message={EMPTY_WALLET} />
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Tap to pay" style={{ flex: 3 }} onPress={scan} />
          <Button title="Scan QR" variant="secondary" style={{ flex: 2 }} onPress={openQr} />
        </View>
      </TabFooter>
    </View>
  );
}
