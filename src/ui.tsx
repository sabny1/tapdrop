import React, { useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useAnimatedReaction, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { CardGlow } from './effects/CardGlow';
import { ContentHiddenContext } from './effects/EffectClock';
import { PortalBackdrop, portalEffect } from './effects/PortalBackdrop';

// UI memakai komponen bawaan React Native; efek bergerak (latar portal, glow kartu, intro tetes air)
// digambar dengan Skia di src/effects. Mengubah shader/JS cukup lewat Fast Refresh, tapi
// menambah library native baru tetap butuh build ulang.

// Gaya "dark glass" monokrom: latar hitam berkilau, permukaan kaca gelap tembus pandang,
// teks putih, tombol utama pil putih.
export const colors = {
  bg: '#08080A',
  surface: 'rgba(255,255,255,0.06)',
  surfaceStrong: 'rgba(255,255,255,0.10)',
  surface2: 'rgba(255,255,255,0.07)',
  border: 'rgba(255,255,255,0.10)',
  borderStrong: 'rgba(255,255,255,0.22)',
  hairline: 'rgba(255,255,255,0.08)',
  pressed: 'rgba(255,255,255,0.16)',
  badge: '#151518',
  text: '#F5F5F7',
  muted: '#8E8E93',
  faint: '#5C5C62',
  ink: '#F5F5F7', // isi tombol utama (pil putih)
  inkText: '#0A0A0B', // teks di atas tombol utama
  positive: '#30D158',
  positiveSoft: 'rgba(48,209,88,0.14)',
  danger: '#FF6961',
  dangerSoft: 'rgba(255,69,58,0.14)',
  dangerBorder: 'rgba(255,105,97,0.28)',
  warn: '#FFD60A',
  warnSoft: 'rgba(255,214,10,0.12)',
  purple: '#C4A7FF',
  purpleSoft: 'rgba(196,167,255,0.14)',
};

export const radius = { sm: 14, md: 20, lg: 28, pill: 999 };

/** Warna angka perubahan harga: hijau naik, merah turun, abu-abu kalau praktis tidak berubah (< 0,005%). */
export function trendColor(changePct: number | null): string {
  if (changePct === null || Math.abs(changePct) < 0.005) return colors.muted;
  return changePct > 0 ? colors.positive : colors.danger;
}

/* ---------- Latar: portal bercahaya (Skia), cadangannya gambar kaca gelap ---------- */

// Dibuat oleh scripts/gen-bg.mjs; dipakai kalau shader portal tidak bisa di-compile.
const BG_IMAGE = require('../assets/bg-glass.png');

/**
 * Latar seluruh layar. `focus` 'intro': cincin portal membingkai logo intro; 'app': busur di atas.
 * `grow`: lihat PortalBackdrop (cincin intro yang tumbuh dari titik jatuhnya tetes).
 * `onReady`: dipanggil begitu latarnya benar-benar tampil di layar.
 */
export function Backdrop({
  focus = 'app',
  grow,
  onReady,
}: {
  focus?: 'intro' | 'app';
  grow?: SharedValue<number>;
  onReady?: () => void;
}) {
  // Latar cadangan (gambar biasa) tampil bersama layarnya, tidak perlu ditunggu.
  useEffect(() => {
    if (!portalEffect) onReady?.();
  }, [onReady]);
  if (portalEffect) return <PortalBackdrop focus={focus} grow={grow} onReady={onReady} />;
  // Image dari require() otomatis diberi width/height sesuai ukuran file (270x600 dp),
  // yang mengalahkan left/right/bottom absoluteFill. Jadi bungkus dengan View absoluteFill
  // dan regangkan gambarnya 100% terhadap View itu.
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      <Image source={BG_IMAGE} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
    </View>
  );
}

/** Lapisan kaca gelap. Tanpa elevation: Android menggambar bayangan elevation
 * tembus ke permukaan transparan sehingga terlihat kotor. */
export const glass = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.border,
} as const;

/* ---------- Tombol pil dengan efek tekan ---------- */

export function Button(props: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useState(() => new Animated.Value(1))[0];
  const variant = props.variant ?? 'primary';
  const disabled = props.disabled || props.loading;
  const animate = (to: number) =>
    Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 6 }).start();

  // Tombol utama nonaktif: kaca redup, bukan putih transparan yang terlihat abu kotor.
  const primaryOff = variant === 'primary' && props.disabled && !props.loading;
  const bg = primaryOff
    ? colors.surfaceStrong
    : variant === 'primary'
      ? colors.ink
      : variant === 'secondary'
        ? colors.surface
        : variant === 'danger'
          ? colors.dangerSoft
          : 'transparent';
  const fg = primaryOff
    ? colors.faint
    : variant === 'primary'
      ? colors.inkText
      : variant === 'ghost'
        ? colors.muted
        : variant === 'danger'
          ? colors.danger
          : colors.text;

  return (
    <Animated.View style={[{ transform: [{ scale }] }, props.style]}>
      <Pressable
        onPress={props.onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled, busy: !!props.loading }}
        onPressIn={() => animate(0.97)}
        onPressOut={() => animate(1)}
        style={[
          s.button,
          { backgroundColor: bg },
          (variant === 'secondary' || primaryOff) && { borderWidth: 1, borderColor: colors.border },
          variant === 'danger' && { borderWidth: 1, borderColor: colors.dangerBorder },
          disabled && !primaryOff && { opacity: 0.45 },
        ]}
      >
        {props.loading ? (
          <ActivityIndicator color={fg} />
        ) : (
          <Text style={[s.buttonText, { color: fg }]}>{props.title}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Tombol kecil lonjong. `filled` = pil putih; default = kaca. */
export function Chip(props: {
  label: string;
  onPress?: () => void;
  filled?: boolean;
  right?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={!props.onPress}
      style={({ pressed }) => [
        s.chip,
        props.filled ? { backgroundColor: colors.ink } : glass,
        pressed && { opacity: 0.75 },
        props.style,
      ]}
    >
      <Text style={[s.chipText, { color: props.filled ? colors.inkText : colors.text }]}>{props.label}</Text>
      {props.right ? (
        <Text style={[s.chipText, { color: props.filled ? '#55555A' : colors.muted, fontWeight: '500' }]}>
          {props.right}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Saklar dua pilihan berbentuk pil kaca (mis. Bayar | Terima). */
export function Segmented<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={[s.segmented, glass]}>
      {props.options.map((o) => {
        const active = o.value === props.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => props.onChange(o.value)}
            style={[s.segment, active && { backgroundColor: colors.ink }]}
          >
            <Text style={[s.segmentText, { color: active ? colors.inkText : colors.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Kontainer & teks ---------- */

/** Kartu kaca gelap dengan glow ungu/cyan yang terus berputar di tepinya (matikan dengan glow={false}). */
export function Card(props: { children: React.ReactNode; style?: StyleProp<ViewStyle>; glow?: boolean }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const flat = StyleSheet.flatten([s.card, props.style]);
  const r = typeof flat?.borderRadius === 'number' ? flat.borderRadius : radius.lg;
  const border = typeof flat?.borderWidth === 'number' ? flat.borderWidth : 1;
  const glow = props.glow !== false;
  return (
    <View
      style={[s.card, props.style]}
      onLayout={
        glow
          ? (e) => {
              const { width, height } = e.nativeEvent.layout;
              setBox((b) => (b && b.w === width && b.h === height ? b : { w: width, h: height }));
            }
          : undefined
      }
    >
      {glow && box ? <CardGlow width={box.w} height={box.h} radius={r} border={border} /> : null}
      {props.children}
    </View>
  );
}

/**
 * Panel kaca yang naik dari bawah di atas latar yang digelapkan; pengganti `Alert.alert` bawaan
 * Android supaya dialog ikut gaya app. Tap di luar panel atau tombol back untuk menutup.
 */
export function Sheet(props: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  // Jarak dari bawah = tinggi navigation bar (gesture atau 3 tombol) + sedikit ruang.
  const insets = useSafeAreaInsets();
  const lift = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (!props.visible) return;
    lift.setValue(0);
    Animated.spring(lift, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 5 }).start();
  }, [props.visible, lift]);
  const translateY = lift.interpolate({ inputRange: [0, 1], outputRange: [56, 0] });

  // Dengan edge-to-edge (default di Android 15+), modal selalu tembus ke bawah status bar dan
  // navigation bar; dua prop ini menyamakan perilakunya di versi yang lebih lama.
  return (
    <Modal
      transparent
      visible={props.visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={props.onClose}
    >
      {/* Disembunyikan dari TalkBack: kalau tidak, ia jadi fokus pertama dan menangkap sentuhan
          di bagian kartu yang bukan teks. Tetap bisa ditutup lewat Back atau tombol Cancel. */}
      <Pressable
        style={s.sheetScrim}
        onPress={props.onClose}
        accessible={false}
        focusable={false}
        importantForAccessibility="no"
      />
      <Animated.View
        pointerEvents="box-none"
        style={[s.sheetWrap, { paddingBottom: insets.bottom + 12, transform: [{ translateY }] }]}
      >
        <Card style={s.sheet}>{props.children}</Card>
      </Animated.View>
    </Modal>
  );
}

const COINGECKO_API_URL = 'https://www.coingecko.com/en/api/?utm_source=tapdrop&utm_medium=referral';

/**
 * Atribusi data CoinGecko (wajib, panduan atribusi CoinGecko): kurs mata uang lokal, harga, dan data
 * likuiditas on-chain. Taruh tepat di atas atau di bawah data itu, satu kali per bagian layar.
 * "Powered by CoinGecko API" berlaku untuk data harga maupun data on-chain dari CoinGecko API.
 */
export function CoinGeckoCredit({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      onPress={() => Linking.openURL(COINGECKO_API_URL).catch(() => {})}
      accessibilityRole="link"
      accessibilityLabel="Powered by CoinGecko API"
      hitSlop={8}
      style={[s.credit, style]}
    >
      <Text style={s.creditText}>
        Powered by <Text style={s.creditBrand}>CoinGecko API</Text>
      </Text>
    </Pressable>
  );
}

/**
 * Panah atas / bawah yang digambar dari View. Karakter panah teks tampil rusak (mirip koma) di font bawaan
 * sebagian HP, mis. TECNO, jadi jangan diganti dengan karakter lagi.
 */
export function Arrow({ down, color, size = 18 }: { down?: boolean; color: string; size?: number }) {
  const head = size * 0.46;
  return (
    <View style={{ width: size, height: size, transform: [{ rotate: down ? '180deg' : '0deg' }] }}>
      <View
        style={{
          position: 'absolute',
          left: (size - head) / 2,
          top: size * 0.14,
          width: head,
          height: head,
          borderTopWidth: 2,
          borderLeftWidth: 2,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: size / 2 - 1,
          top: size * 0.1,
          width: 2,
          height: size * 0.8,
          borderRadius: 1,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.sectionLabel}>{children}</Text>
      {right}
    </View>
  );
}

export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, strong && { color: colors.text, fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.hairline, marginVertical: 2 }} />;
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'positive' | 'warn' | 'purple' }) {
  const map = {
    neutral: [colors.surface, colors.muted],
    positive: [colors.positiveSoft, colors.positive],
    warn: [colors.warnSoft, colors.warn],
    purple: [colors.purpleSoft, colors.purple],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      <View style={[s.pillDot, { backgroundColor: fg }]} />
      <Text style={[s.pillText, { color: fg }]}>{label}</Text>
    </View>
  );
}

/**
 * Pesan gagal. `numberOfLines`: dipotong sekian baris, untuk footer tombol utama yang tidak ikut
 * digulir (pesan panjang tidak boleh menghabiskan layar kecil); tap untuk membaca seluruhnya.
 */
export function ErrorBanner({ message, numberOfLines }: { message: string | null; numberOfLines?: number }) {
  // Hanya pesan yang di-tap yang dibuka penuh; pesan berikutnya kembali dipotong.
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (!message) return null;
  const clipped = !!numberOfLines && openFor !== message;
  const body = (
    <>
      <Text style={s.errorIcon}>!</Text>
      <Text style={s.errorText} numberOfLines={clipped ? numberOfLines : undefined}>
        {message}
      </Text>
    </>
  );
  if (!numberOfLines) return <View style={s.errorBanner}>{body}</View>;
  return (
    <Pressable style={s.errorBanner} onPress={() => setOpenFor((cur) => (cur === message ? null : message))}>
      {body}
    </Pressable>
  );
}

/** Pesan informasi (bukan kegagalan), mis. wallet masih kosong. */
export function Notice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View style={[s.errorBanner, { backgroundColor: colors.warnSoft }]}>
      <Text style={[s.errorIcon, { backgroundColor: colors.warn }]}>i</Text>
      <Text style={[s.errorText, { color: colors.warn }]}>{message}</Text>
    </View>
  );
}

/** Lingkaran berisi huruf depan, dipakai untuk merchant dan token. */
export function Avatar({ label, size = 44, color = colors.surfaceStrong }: { label: string; size?: number; color?: string }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: size * 0.4 }}>
        {label.trim().charAt(0).toUpperCase() || '?'}
      </Text>
    </View>
  );
}

/** Angka besar dengan satuan kecil, mis. "4.50 USDC". */
export function BigAmount({ value, unit, size = 52 }: { value: string; unit: string; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 }}>
      <Text
        style={{ color: colors.text, fontSize: size, fontWeight: '700', letterSpacing: -1.5 }}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={{ color: colors.muted, fontSize: size * 0.34, fontWeight: '600', marginBottom: size * 0.15 }}>
        {unit}
      </Text>
    </View>
  );
}

/* ---------- Ikon kecil dari View biasa (tanpa library ikon) ---------- */

export type IconName = 'usdc' | 'wallet' | 'coins' | 'link' | 'nfc' | 'net';

export function MiniIcon({ name, size = 38 }: { name: IconName; size?: number }) {
  const line = colors.text;
  let inner: React.ReactNode = null;
  switch (name) {
    case 'usdc':
      inner = (
        <View style={[s.iconCircle, { borderColor: line }]}>
          <Text style={{ color: line, fontSize: 10, fontWeight: '900', lineHeight: 12 }}>$</Text>
        </View>
      );
      break;
    case 'wallet':
      inner = (
        <View style={{ width: 18, height: 14, borderRadius: 4, borderWidth: 1.5, borderColor: line, justifyContent: 'center', alignItems: 'flex-end', paddingRight: 2 }}>
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: line }} />
        </View>
      );
      break;
    case 'coins':
      inner = (
        <View style={{ width: 20, height: 16 }}>
          <View style={[s.iconCircleSm, { borderColor: line, left: 0, top: 3 }]} />
          <View style={[s.iconCircleSm, { borderColor: line, left: 7, top: 0, backgroundColor: colors.badge }]} />
        </View>
      );
      break;
    case 'link':
      inner = (
        <View style={{ width: 18, height: 18 }}>
          <View style={{ position: 'absolute', left: 0, top: 4, width: 12, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: line }} />
          <View style={{ position: 'absolute', left: 5, top: 0, width: 12, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: line, backgroundColor: colors.badge }} />
        </View>
      );
      break;
    case 'net':
      inner = (
        <View style={[s.iconCircle, { borderColor: line, width: 18, height: 18, borderRadius: 9 }]}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: line }} />
        </View>
      );
      break;
    case 'nfc':
      inner = <NfcGlyph size={22} color={line} />;
      break;
  }
  return (
    <View style={[s.miniIcon, { width: size, height: size, borderRadius: size * 0.32 }]}>{inner}</View>
  );
}

/** Baris daftar di dalam kartu kaca: ikon, judul, keterangan, nilai, panah. */
export function ListRow(props: {
  icon: IconName;
  /** Menggantikan ikon kecil, mis. logo koin. */
  logo?: React.ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  highlight?: boolean;
  chevron?: boolean;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={!props.onPress}
      style={({ pressed }) => [s.listRow, props.highlight && s.listRowHi, pressed && { backgroundColor: colors.pressed }]}
    >
      {props.logo ?? <MiniIcon name={props.icon} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.listTitle}>{props.title}</Text>
        {props.subtitle ? <Text style={s.listSub}>{props.subtitle}</Text> : null}
      </View>
      {props.value ? (
        <Text style={[s.listValue, props.highlight && { fontSize: 20, fontWeight: '700', color: colors.text }]}>
          {props.value}
        </Text>
      ) : null}
      {props.chevron ? <Text style={s.chevron}>›</Text> : null}
    </Pressable>
  );
}

/* ---------- Keypad angka ---------- */

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

/** Mengubah string nominal sesuai tombol keypad. Maks. `decimals` angka desimal. */
export function applyKey(current: string, key: string, decimals = 6): string {
  if (key === '⌫') return current.slice(0, -1);
  if (key === '.') {
    if (decimals === 0 || current.includes('.')) return current;
    return current === '' ? '0.' : current + '.';
  }
  if (current === '0') return key;
  const [, frac] = current.split('.');
  if (frac !== undefined && frac.length >= decimals) return current;
  if (current.replace('.', '').length >= 9) return current;
  return current + key;
}

export function Keypad({ onKey }: { onKey: (key: string) => void }) {
  return (
    <View style={s.keypad}>
      {KEYS.map((k) => (
        <Pressable
          key={k}
          onPress={() => onKey(k)}
          style={({ pressed }) => [
            s.key,
            k === '⌫' && { backgroundColor: 'transparent', borderColor: 'transparent' },
            pressed && { backgroundColor: colors.pressed },
          ]}
        >
          <Text style={[s.keyText, k === '⌫' && { fontSize: 22 }]}>{k}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/* ---------- Ikon NFC (gelombang) dari View biasa ---------- */

export function NfcGlyph({ size = 64, color = colors.text }: { size?: number; color?: string }) {
  const arcs = [0.35, 0.62, 0.9];
  // Digeser 0.16 x size ke kiri supaya titik + busur terlihat di tengah (sama dengan logo splash).
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateX: -size * 0.16 }],
      }}
    >
      {arcs.map((f, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            width: size * f,
            height: size * f,
            borderRadius: (size * f) / 2,
            borderWidth: Math.max(1.5, size * 0.06),
            borderColor: color,
            borderLeftColor: 'transparent',
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            opacity: 1 - i * 0.2,
          }}
        />
      ))}
      <View
        style={{
          width: size * 0.14,
          height: size * 0.14,
          borderRadius: size,
          backgroundColor: color,
          marginRight: size * 0.12,
        }}
      />
    </View>
  );
}

// Logo Tapdrop "Ripple" (dibuat oleh scripts/gen-brand.mjs): logo putih setinggi 92% kotak.
const LOGO_MARK = require('../assets/logo-mark.png');

/** Logo Tapdrop: tetes padat dengan dua garis tetes konsentris, dalam kotak size x size. */
export function LogoBadge({ size = 64 }: { size?: number }) {
  return <Image source={LOGO_MARK} resizeMode="contain" style={{ width: size, height: size }} />;
}

/* ---------- Lingkaran tap dengan gelombang berdenyut ---------- */

export function TapTarget(props: {
  active: boolean;
  onPress?: () => void;
  size?: number;
  label: string;
  sublabel?: string;
}) {
  const size = props.size ?? 150;
  const rings = useState(() => [0, 1, 2].map(() => new Animated.Value(0)))[0];
  const breathe = useState(() => new Animated.Value(0))[0];
  // Tab-nya sedang tidak tampil (mis. menunggu pembayaran sambil buka Profile): gelombang berhenti.
  // Animasi native tetap memaksa layar digambar ulang tiap frame walau tidak terlihat.
  const hiddenValue = useContext(ContentHiddenContext);
  const [hidden, setHidden] = useState(false);
  useAnimatedReaction(
    () => hiddenValue.get(),
    (now, before) => {
      if (now !== before) scheduleOnRN(setHidden, now);
    },
  );

  useEffect(() => {
    if (hidden) return;
    const loops = rings.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * (props.active ? 450 : 900)),
          Animated.timing(v, {
            toValue: 1,
            duration: props.active ? 1400 : 2600,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    const breath = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1300, useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 1300, useNativeDriver: true }),
      ]),
    );
    loops.forEach((l) => l.start());
    breath.start();
    return () => {
      loops.forEach((l) => l.stop());
      breath.stop();
      rings.forEach((r) => r.setValue(0));
    };
  }, [props.active, hidden, rings, breathe]);

  const coreScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });

  return (
    <View style={{ alignItems: 'center', gap: 16 }}>
      <View style={{ width: size * 1.8, height: size * 1.8, alignItems: 'center', justifyContent: 'center' }}>
        {rings.map((v, i) => (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: 1,
              borderColor: colors.text,
              opacity: v.interpolate({ inputRange: [0, 1], outputRange: [props.active ? 0.5 : 0.3, 0] }),
              transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }],
            }}
          />
        ))}
        <Animated.View style={{ transform: [{ scale: coreScale }] }}>
          <Pressable
            onPress={props.onPress}
            disabled={!props.onPress}
            style={({ pressed }) => [
              {
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: colors.badge,
                borderWidth: 1.5,
                borderColor: colors.borderStrong,
                alignItems: 'center',
                justifyContent: 'center',
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            <NfcGlyph size={size * 0.42} />
          </Pressable>
        </Animated.View>
      </View>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Text style={s.tapLabel}>{props.label}</Text>
        {props.sublabel ? <Text style={s.tapSublabel}>{props.sublabel}</Text> : null}
      </View>
    </View>
  );
}

/* ---------- Tanda sukses dengan animasi pop ---------- */

export function SuccessMark({ size = 92 }: { size?: number }) {
  const pop = useState(() => new Animated.Value(0))[0];
  const ring = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, bounciness: 14, speed: 8 }),
      Animated.timing(ring, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [pop, ring]);
  return (
    <View style={{ width: size * 1.8, height: size * 1.8, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.5,
          borderColor: colors.text,
          opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }],
        }}
      />
      <Animated.View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.ink,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pop }],
        }}
      >
        <Text style={{ color: colors.inkText, fontSize: size * 0.48, fontWeight: '900' }}>✓</Text>
      </Animated.View>
    </View>
  );
}

/* ---------- Gaya bersama ---------- */

export function shortAddress(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

export const styles = StyleSheet.create({
  screen: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28, gap: 14 },
  center: { alignItems: 'center' },
  hero: {
    color: colors.text,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.9,
    textAlign: 'center',
  },
  heroLeft: { color: colors.text, fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.9 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  label: { color: colors.muted, fontSize: 13 },
  value: { color: colors.text, fontSize: 16, fontWeight: '600' },
  input: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 15,
  },
  mono: { color: colors.muted, fontSize: 12, fontFamily: 'monospace' },
});

const s = StyleSheet.create({
  button: {
    borderRadius: radius.pill,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '700', letterSpacing: 0.2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  chipText: { fontSize: 13, fontWeight: '700' },
  segmented: { flexDirection: 'row', padding: 4, borderRadius: radius.pill, gap: 4 },
  segment: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill },
  segmentText: { fontSize: 13, fontWeight: '700' },
  card: {
    ...glass,
    borderRadius: radius.lg,
    padding: 18,
    gap: 12,
  },
  sheetScrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.62)' },
  // paddingBottom (dari safe area) memberi ruang untuk garis gesture / navigation bar.
  sheetWrap: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12 },
  sheet: { backgroundColor: '#111115', padding: 20, gap: 14 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  sectionLabel: { color: colors.text, fontSize: 16, fontWeight: '700' },
  credit: { alignSelf: 'center', paddingVertical: 2 },
  creditText: { color: colors.faint, fontSize: 12 },
  creditBrand: { color: colors.muted, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowLabel: { color: colors.muted, fontSize: 14 },
  rowValue: { color: colors.muted, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  errorBanner: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: 14,
  },
  errorIcon: {
    color: colors.inkText,
    backgroundColor: colors.danger,
    width: 20,
    height: 20,
    borderRadius: 10,
    textAlign: 'center',
    fontWeight: '900',
    fontSize: 13,
    lineHeight: 20,
  },
  errorText: { color: colors.danger, fontSize: 14, flex: 1, lineHeight: 20 },
  miniIcon: {
    backgroundColor: colors.badge,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleSm: { position: 'absolute', width: 13, height: 13, borderRadius: 7, borderWidth: 1.5 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  listRowHi: { backgroundColor: colors.surfaceStrong, paddingVertical: 16 },
  listTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  listSub: { color: colors.muted, fontSize: 13 },
  listValue: { color: colors.muted, fontSize: 14, fontWeight: '500' },
  chevron: { color: colors.faint, fontSize: 24, marginTop: -3 },
  // Tinggi tombol ±51 dp (tetap di atas 48 dp): keypad + tombol utama muat di atas tab bar.
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  key: {
    width: '31.5%',
    paddingVertical: 11,
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
  },
  keyText: { color: colors.text, fontSize: 22, fontWeight: '500' },
  tapLabel: { color: colors.text, fontSize: 20, fontWeight: '700' },
  tapSublabel: { color: colors.muted, fontSize: 14, textAlign: 'center', maxWidth: 270, lineHeight: 20 },
});
