// Format angka uang dan token untuk halaman Assets. Semua tanpa notasi e (1e-7), karena harga token
// long-tail bisa sangat kecil.

const MINUS = '−';

/** Buang nol di ujung desimal: "0.5000" -> "0.5", "12.00" -> "12". */
function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Desimal yang dibutuhkan supaya `v` (0 < v < 1) tampil dengan `digits` angka penting. */
function decimalsFor(v: number, digits: number): number {
  return Math.min(18, digits - 1 - Math.floor(Math.log10(v)));
}

function grouped(v: number, decimals: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Nilai dalam USD, mis. "$1,234.56". Nilai kecil yang bukan nol jadi "<$0.01". */
export function usd(v: number): string {
  if (v < 0) return MINUS + usd(-v);
  if (v > 0 && v < 0.005) return '<$0.01';
  return `$${grouped(v, 2)}`;
}

/** Perubahan nilai dalam USD dengan tanda, mis. "+$12.30" atau "−$4.05". */
export function signedUsd(v: number): string {
  const rounded = Math.round(Math.abs(v) * 100) / 100;
  if (rounded === 0) return '$0.00';
  return `${v > 0 ? '+' : MINUS}$${grouped(rounded, 2)}`;
}

/**
 * Harga satu token: 2 desimal mulai $1, 4 desimal mulai $0.01, di bawah itu 4 angka penting
 * ("$0.00001234").
 */
export function price(v: number): string {
  if (!(v > 0)) return '$0.00';
  if (v >= 1) return `$${grouped(v, 2)}`;
  if (v >= 0.01) return `$${v.toFixed(4)}`;
  return `$${trimZeros(v.toFixed(decimalsFor(v, 4)))}`;
}

const UNITS = [
  { n: 1e12, s: 'T' },
  { n: 1e9, s: 'B' },
  { n: 1e6, s: 'M' },
  { n: 1e3, s: 'K' },
];

/** Angka USD besar yang diringkas, mis. "$1.23B", "$45.6M", "$980K". */
export function compactUsd(v: number): string {
  const abs = Math.abs(v);
  const i = UNITS.findIndex((u) => abs >= u.n);
  if (i === -1) return usd(v);
  let unit = UNITS[i];
  let scaled = Number((abs / unit.n).toPrecision(3));
  // 999,999 dibulatkan jadi 1000K: naik ke satuan berikutnya ($1M).
  if (scaled >= 1000 && i > 0) {
    unit = UNITS[i - 1];
    scaled = Number((abs / unit.n).toPrecision(3));
  }
  return `${v < 0 ? MINUS : ''}$${scaled}${unit.s}`;
}

/** Persen dengan tanda, mis. "+2.31%" atau "−0.48%". */
export function pct(v: number): string {
  const abs = Math.abs(v);
  const body = abs >= 1000 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(2);
  if (body === '0.00') return '0.00%';
  return `${v > 0 ? '+' : MINUS}${body}%`;
}

/** Jumlah token: dikelompokkan per ribuan, desimal secukupnya ("12,345.67", "0.000123"). */
export function tokenAmount(v: number): string {
  if (v >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (v >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (!(v > 0)) return '0';
  return trimZeros(v.toFixed(Math.max(4, decimalsFor(v, 4))));
}

/** Mata uang yang di kehidupan sehari-hari tidak memakai sen. */
const NO_CENTS = new Set(['idr', 'jpy', 'vnd', 'krw']);

export function localDecimals(currency: string): number {
  return NO_CENTS.has(currency) ? 0 : 2;
}

/** Nilai yang sudah dalam mata uang lokal, mis. "1,234.56 SGD" atau "17,500 IDR". */
export function localAmount(value: number, currency: string): string {
  return `${grouped(value, localDecimals(currency))} ${currency.toUpperCase()}`;
}

/** Nilai USD dalam mata uang lokal (kurs USDC dari CoinGecko), mis. "≈ 1,234.56 SGD". */
export function localMoney(valueUsd: number, rate: number, currency: string): string {
  return `≈ ${localAmount(valueUsd * rate, currency)}`;
}

/** Perubahan nilai (USD) dalam mata uang lokal dengan tanda, mis. "+1,234 IDR" atau "−0.05 SGD". */
export function signedLocal(valueUsd: number, rate: number, currency: string): string {
  const factor = 10 ** localDecimals(currency);
  const rounded = Math.round(Math.abs(valueUsd * rate) * factor) / factor;
  const sign = rounded === 0 ? '' : valueUsd > 0 ? '+' : MINUS;
  return `${sign}${localAmount(rounded, currency)}`;
}

/**
 * Harga yang diketik dalam mata uang lokal jadi nominal tagihan USDC (dibulatkan ke 4 desimal). `rate` = harga
 * 1 USDC dalam mata uang itu. null kalau belum ada harga atau kurs, atau hasilnya nol.
 */
export function localToUsdc(local: string, rate: number | null): string | null {
  const value = Number(local);
  if (!rate || !(rate > 0) || !(value > 0)) return null;
  const usdc = (value / rate).toFixed(4);
  return Number(usdc) > 0 ? trimZeros(usdc) : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = (n: number) => String(n).padStart(2, '0');

/** Waktu satu titik grafik (jam HP): "14:30" untuk 24 jam, "Mon 14:00" untuk 7 hari, "Dec 3" untuk 30 hari. */
export function chartTime(ms: number, range: '24h' | '7d' | '30d'): string {
  const d = new Date(ms);
  const clock = clockTime(ms);
  if (range === '24h') return clock;
  if (range === '7d') return `${DAYS[d.getDay()]} ${clock}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/* ---------- Riwayat pembayaran ---------- */

/**
 * Jumlah USDC dari string desimal yang persis (mis. "2.5" dari riwayat): dikelompokkan per ribuan, minimal 2
 * desimal, dan semua desimal yang ada ("2.50", "0.000001", "1,234.50"). Tanpa Number, jadi tidak dibulatkan.
 */
export function usdcAmount(amount: string): string {
  const [whole = '0', fraction = ''] = amount.split('.');
  const groupedWhole = (whole.replace(/^0+(?=\d)/, '') || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${groupedWhole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

/** Biaya jaringan dalam SOL, mis. "0.000005 SOL". */
export function solAmount(lamports: number): string {
  return `${trimZeros((lamports / 1e9).toFixed(9))} SOL`;
}

/** Jam HP, 24 jam: "09:05". */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Tanggal lengkap dengan jam: "Dec 8, 2026, 14:10". */
export function fullDate(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${clockTime(ms)}`;
}

/**
 * Judul kelompok hari di riwayat (jam HP): "Today", "Yesterday", "Tue, Dec 1" tahun ini, "Dec 31, 2025" tahun
 * lain. Waktu blok yang sedikit di depan jam HP tetap "Today".
 */
export function dayLabel(ms: number, now: number): string {
  const d = new Date(ms);
  const today = new Date(now);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  // Dibulatkan: hari peralihan jam musim panas panjangnya 23 atau 25 jam.
  const daysAgo = Math.round((midnight(today) - midnight(d)) / 86_400_000);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (d.getFullYear() === today.getFullYear()) return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
