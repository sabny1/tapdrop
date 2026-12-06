import React, { useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DROP_END, DropReveal } from '../effects/DropReveal';
import { brandStyles, introLayout } from '../IntroSplash';
import { friendlyError } from '../errors';
import { confirm } from '../haptics';
import { useIntroHoldsLogo, useIntroStage } from '../introStage';
import { useSession } from '../session';
import { Button, Sheet, colors, styles } from '../ui';
import { IS_SEEKER, SEEKER_WALLET_UNAVAILABLE, detectWallets, type LoginMethod, type WalletOptions } from '../wallet';

const PLAY_STORE_SEARCH = 'market://search?q=solana%20wallet&c=apps';
const PLAY_STORE_WEB = 'https://play.google.com/store/search?q=solana%20wallet&c=apps';

type Problem = { title: string; message: string; action: 'other' | 'retry' | 'store' | null };

/**
 * Login = hubungkan wallet. Layar ini melanjutkan intro: logo dan nama Tapdrop di posisi yang sama
 * persis, tombolnya muncul di bawah saat intro memudar.
 *
 * - "Continue with Seeker" hanya tampil kalau Android memastikan App Link Solana Mobile mengarah ke
 *   wallet MWA (Seed Vault Wallet di Seeker), jadi tombolnya tidak pernah membuka browser.
 * - "Use another wallet" / "Connect wallet": Android yang memilih wallet (Phantom, Solflare, ...).
 */
export function LoginScreen() {
  const { login } = useSession();
  const stage = useIntroStage();
  const introHoldsLogo = useIntroHoldsLogo();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [actionsTop, setActionsTop] = useState(Infinity);
  const [busy, setBusy] = useState<LoginMethod | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  // Wallet yang tersedia; dicek ulang setiap kembali ke app (mis. baru memasang wallet).
  const [wallets, setWallets] = useState<WalletOptions>(detectWallets);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setWallets(detectWallets());
    });
    return () => sub.remove();
  }, []);

  // Logo: frame terakhir intro tetes air, digambar sekali.
  const finalFrame = useSharedValue(DROP_END);

  // Selama intro, layar ini tersembunyi (intro sedang memainkan logonya sendiri). Saat intro mulai
  // memudar, logo + nama dipasang di posisi yang sama dan tombol naik dari bawah. Kalau intro
  // menahan logonya, logo di sini baru terlihat saat intro dilepas (identik per piksel, jadi
  // pergantiannya tak kelihatan); kanvasnya sudah dipasang lebih dulu supaya sempat menggambar.
  const introDone = stage !== 'intro';
  const logoVisible = stage === 'app' || (stage === 'leaving' && !introHoldsLogo);

  // Dipasang setelah intro mulai pergi (mis. sesudah logout): tidak ada logo intro untuk
  // dilanjutkan, jadi logo + nama muncul memudar sendiri begitu siap digambar.
  const [ownEntrance] = useState(stage !== 'intro');
  const entrance = useSharedValue(ownEntrance ? 0 : 1);
  const { w, h } = size;
  useEffect(() => {
    if (ownEntrance && w > 0) entrance.set(withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) }));
  }, [ownEntrance, w, entrance]);
  const entranceStyle = useAnimatedStyle(() => ({ opacity: entrance.get() }));

  const actions = useSharedValue(0);
  useEffect(() => {
    if (introDone) actions.value = withDelay(150, withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) }));
  }, [introDone, actions]);
  const actionsStyle = useAnimatedStyle(() => ({
    opacity: actions.value,
    transform: [{ translateY: (1 - actions.value) * 18 }],
  }));

  async function start(method: LoginMethod) {
    if (busy) return;
    setProblem(null);
    setBusy(method);
    try {
      await login(method);
      // Berhasil: layar ini memudar lalu diganti tab app. Tombolnya tetap "loading" sampai hilang,
      // supaya tidak sempat kembali ke keadaan awal di tengah pudar.
      confirm();
    } catch (e) {
      setBusy(null);
      setProblem(loginProblem(e, method));
    }
  }

  function openStore() {
    Linking.openURL(PLAY_STORE_SEARCH).catch(() => Linking.openURL(PLAY_STORE_WEB).catch(() => {}));
  }

  const layout = introLayout(w, h);
  const seeker = wallets.seeker;
  const noWallet = wallets.installed?.length === 0;
  // Layar sangat pendek: nama Tapdrop disembunyikan daripada tertimpa tombol.
  const showBrand = actionsTop >= layout.textTop + 80;

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.w === width && s.h === height ? s : { w: width, h: height }));
      }}
    >
      {w > 0 && introDone ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, entranceStyle]}>
          {/* collapsable={false}: wadah ini tidak boleh dilebur React Native saat opacity-nya
              berubah, karena kanvas di dalamnya akan dipasang ulang dan sempat kosong. */}
          <View collapsable={false} style={[StyleSheet.absoluteFill, { opacity: logoVisible ? 1 : 0 }]}>
            <View style={brandStyles.logo}>
              <DropReveal width={w} height={h} time={finalFrame} />
            </View>
          </View>
          {showBrand ? (
            <View style={[brandStyles.below, { top: layout.textTop }]}>
              <Text style={brandStyles.brand}>Tapdrop</Text>
              <Text style={brandStyles.tagline}>Tap. Pay. Done.</Text>
            </View>
          ) : null}
        </Animated.View>
      ) : null}

      <Animated.View
        style={[s.actions, { paddingBottom: insets.bottom + 18 }, actionsStyle]}
        pointerEvents={introDone ? 'box-none' : 'none'}
        onLayout={(e) => setActionsTop(e.nativeEvent.layout.y)}
      >
        {seeker ? (
          <>
            <Button
              title={IS_SEEKER ? 'Continue with Seeker' : `Continue with ${seeker.label}`}
              onPress={() => start('seeker')}
              loading={busy === 'seeker'}
              disabled={!!busy && busy !== 'seeker'}
            />
            <Button
              title="Use another wallet"
              variant="secondary"
              onPress={() => start('other')}
              loading={busy === 'other'}
              disabled={!!busy && busy !== 'other'}
            />
          </>
        ) : noWallet ? (
          <Button title="Get a Solana wallet" onPress={openStore} />
        ) : (
          <Button title="Connect wallet" onPress={() => start('other')} loading={busy === 'other'} />
        )}
        <Text style={s.hint}>{walletHint(wallets)}</Text>
        <Text style={s.fine}>Tapdrop never sees your private keys</Text>
      </Animated.View>

      <Sheet visible={!!problem} onClose={() => setProblem(null)}>
        <Text style={styles.title}>{problem?.title}</Text>
        <Text style={styles.subtitle}>{problem?.message}</Text>
        <View style={{ gap: 4, marginTop: 4 }}>
          {problem?.action === 'other' ? (
            <Button
              title="Use another wallet"
              onPress={() => {
                setProblem(null);
                start('other');
              }}
            />
          ) : problem?.action === 'retry' ? (
            <Button
              title="Try again"
              onPress={() => {
                setProblem(null);
                start('other');
              }}
            />
          ) : problem?.action === 'store' ? (
            <Button
              title="Open Play Store"
              onPress={() => {
                setProblem(null);
                openStore();
              }}
            />
          ) : null}
          <Button title="Close" variant="ghost" onPress={() => setProblem(null)} />
        </View>
      </Sheet>
    </View>
  );
}

/** Keterangan kecil di bawah tombol: wallet apa yang akan terbuka. */
function walletHint({ seeker, installed }: WalletOptions): string {
  if (!installed) return 'Works with Phantom, Solflare and other Solana wallets';
  const others = installed.filter((w) => w.packageName !== seeker?.packageName).map((w) => w.label);
  if (seeker) {
    return others.length ? `Or choose ${listNames(others)}` : 'Or use Phantom, Solflare and other Solana wallets';
  }
  if (installed.length === 0) return 'No Solana wallet found on this phone yet';
  if (installed.length === 1) return `Opens ${installed[0].label}`;
  return `${listNames(installed.map((w) => w.label))} · Android asks which`;
}

function listNames(names: string[]) {
  if (names.length <= 2) return names.join(' or ');
  return `${names.slice(0, 2).join(', ')} or another`;
}

/** Pesan untuk login yang gagal; null = tidak perlu pesan (dibatalkan sendiri oleh pengguna). */
function loginProblem(e: unknown, method: LoginMethod): Problem | null {
  const err = (typeof e === 'object' && e !== null ? e : {}) as { code?: unknown; name?: unknown; message?: unknown };
  // Kode dari modul native MWA bisa berupa kalimat (mis. "Timed out waiting for ..."), jadi
  // kode dan pesannya dicek bersama.
  const text = `${typeof err.code === 'string' ? err.code : ''} ${typeof err.message === 'string' ? err.message : ''}`;

  if (__DEV__) console.log('[Tapdrop] login error:', e);
  if (err.code === 'ERROR_ASSOCIATION_CANCELLED' || /cancelled by user|association cancelled/i.test(text)) return null;
  // Wallet ditutup (Back, atau Tapdrop dibuka lagi dari launcher) saat permintaan connect masih
  // menunggu: modul native membatalkannya dan JS menerima CancellationException tanpa kode. Kalau
  // ditutup tepat sebelum permintaannya terkirim, pesannya "client is disconnected".
  if (err.code === 'EUNSPECIFIED' && /CancellationException|client is disconnected/i.test(text)) return null;
  // Ditolak di wallet (kode protokol -1): pengguna sendiri yang membatalkan.
  if (err.name === 'SolanaMobileWalletAdapterProtocolError' && err.code === -1) return null;

  const timedOut = err.code === 'ERROR_SESSION_TIMEOUT' || /timed? ?out/i.test(text);
  const notFound = err.code === 'ERROR_WALLET_NOT_FOUND' || /no installed wallet/i.test(text);
  if (method === 'seeker') {
    if (err.code === SEEKER_WALLET_UNAVAILABLE || notFound) {
      return {
        title: 'Seed Vault Wallet isn’t available',
        message: 'Update Seed Vault Wallet in the Solana dApp Store, or connect another wallet.',
        action: 'other',
      };
    }
    if (timedOut) {
      return { title: 'Seed Vault Wallet didn’t respond', message: 'Try again, or connect another wallet.', action: 'other' };
    }
  } else {
    if (notFound) {
      return {
        title: 'No wallet app found',
        message: 'Install a Solana wallet such as Phantom or Solflare, then come back to connect.',
        action: 'store',
      };
    }
    if (timedOut) {
      return {
        title: 'The wallet didn’t connect',
        message:
          'Pick a wallet within a few seconds and try again. If the wrong wallet keeps opening, clear its “Open by default” setting in Android Settings.',
        action: 'retry',
      };
    }
  }
  return { title: 'Couldn’t connect', message: friendlyError(e), action: method === 'seeker' ? 'other' : 'retry' };
}

const s = StyleSheet.create({
  actions: { position: 'absolute', left: 20, right: 20, bottom: 0, gap: 10 },
  hint: { color: colors.muted, fontSize: 13, textAlign: 'center', marginTop: 4 },
  fine: { color: colors.faint, fontSize: 12, textAlign: 'center' },
});
