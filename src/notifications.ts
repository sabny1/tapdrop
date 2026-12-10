import { Platform } from 'react-native';
import {
  AndroidImportance,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';

/**
 * Kanal Android untuk notifikasi pembayaran. Prioritas tinggi supaya muncul sebagai banner di atas layar;
 * getarnya dimatikan karena layar sukses sudah bergetar sendiri (di mode getar, Android tetap mengganti
 * suaranya dengan getar singkat). Setelah kanal dibuat, prioritas, suara, dan getarnya hanya bisa diubah
 * pengguna di Settings: untuk mengubahnya dari aplikasi perlu id kanal baru.
 */
const CHANNEL_ID = 'payments';

/** Pembayaran yang baru berhasil: diterima (tab Receive) atau dikirim (tab Pay). */
export type PaymentNotice =
  | { kind: 'received'; amount: string; store: string; note?: string; signature: string }
  | { kind: 'sent'; amount: string; to: string; paidWith: string; note?: string; signature: string };

// Notifikasi harus tampil selagi aplikasi terbuka, karena pembayaran hanya terpantau saat itu (timer React
// Native berhenti di latar belakang). expo-notifications 58 sudah begitu secara bawaan; handler ini
// menetapkannya sendiri supaya tidak bergantung pada bawaan library, dan tanpa badge.
setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    // Di Android, tanpa suara banner di atas layar tidak muncul, apa pun prioritasnya.
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Dialog izin di sesi aplikasi ini (jawabannya: diizinkan atau tidak), null kalau belum ditanya. Dialognya
 * muncul paling banyak sekali per sesi: di akhir pengenalan, atau saat pembayaran pertama berhasil.
 * Pemanggil lain selagi dialog masih terbuka (satu HP menjalankan Pay dan Receive) menunggu jawaban yang sama.
 */
let prompt: Promise<boolean> | null = null;

async function allowed(): Promise<boolean> {
  if ((await getPermissionsAsync()).granted) return true;
  // canAskAgain sengaja tidak dipakai: di Android, Expo mencatat dialog yang ditutup tanpa jawaban (back,
  // ketuk di luar) sebagai "diblokir" untuk seterusnya, padahal Android masih mau menampilkannya. Kalau
  // izinnya memang diblokir, permintaan ini langsung dijawab "tidak" tanpa dialog.
  prompt ??= requestPermissionsAsync().then(
    (result) => result.granted,
    () => false,
  );
  return prompt;
}

/** Android 13+: dialog izin notifikasi baru bisa muncul setelah aplikasi punya kanal. */
async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Payments',
    description: 'A notice when a payment you send or receive goes through.',
    importance: AndroidImportance.HIGH,
    enableVibrate: false,
  });
}

/** Minta izin notifikasi lebih awal (lihat permissions.ts). Tidak pernah melempar error. */
export async function askNotificationPermission(): Promise<void> {
  try {
    await ensureChannel();
    await allowed();
  } catch {
    // Diminta lagi saat pembayaran pertama berhasil.
  }
}

function content(notice: PaymentNotice): { title: string; body: string } {
  // Note tagihan (message Solana Pay), mis. "Coffee Latte"; kosong atau cuma spasi tidak ditulis.
  const note = notice.note?.trim();
  if (notice.kind === 'received') {
    return {
      title: 'Payment received',
      body: [`+${notice.amount} USDC`, notice.store, note].filter(Boolean).join(' · '),
    };
  }
  const swapped = notice.paidWith !== 'USDC' ? ` · paid with ${notice.paidWith}` : '';
  return {
    title: 'Payment successful',
    body: `${notice.amount} USDC to ${notice.to}${note ? ` · ${note}` : ''}${swapped}`,
  };
}

/**
 * Tampilkan notifikasi untuk pembayaran yang baru berhasil. Tidak pernah melempar error: notifikasi hanya
 * pelengkap layar sukses, jadi kegagalannya (izin ditolak, modul native error) cukup diabaikan.
 */
export async function notifyPayment(notice: PaymentNotice): Promise<void> {
  try {
    await ensureChannel();
    if (!(await allowed())) return;
    await scheduleNotificationAsync({
      // Satu notifikasi per pembayaran per sisi: panggilan kedua menggantikan yang pertama.
      identifier: `${notice.kind}:${notice.signature}`,
      content: { ...content(notice), sound: 'default' },
      trigger: { channelId: CHANNEL_ID },
    });
  } catch {
    // Diabaikan, lihat keterangan fungsi.
  }
}
