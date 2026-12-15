/**
 * Daftar toko: merchant mendaftarkan toko tetapnya, pembeli melihat yang terdekat. Disimpan di proxy
 * Tapdrop (proxy/worker.js). Pendaftaran pertama ditandatangani wallet merchant; sesudah itu perubahan
 * (termasuk buka/tutup) cukup pakai key acak yang disimpan di HP ini.
 */
import { Buffer } from 'buffer';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { API_HEADERS, STORES_URL } from './config';

export const STORE_TYPES = [
  { id: 'food', label: 'Food & drinks' },
  { id: 'grocery', label: 'Groceries' },
  { id: 'fashion', label: 'Fashion' },
  { id: 'services', label: 'Services' },
  { id: 'other', label: 'Other' },
] as const;

export type StoreType = (typeof STORE_TYPES)[number]['id'];
export type Place = { lat: number; lng: number };
export type StoreInfo = Place & { name: string; type: StoreType; address: string; open: boolean };
export type ListedStore = StoreInfo & { id: string };

/** Meminta tanda tangan wallet untuk sebuah teks; hasilnya 64 byte ed25519. */
export type SignText = (message: string) => Promise<Uint8Array>;

export const storeTypeLabel = (type: string) => STORE_TYPES.find((t) => t.id === type)?.label ?? 'Other';

/** Sama persis dengan signedByWallet() di proxy. */
function storeMessage(wallet: string, name: string, signedAt: number) {
  return `Tapdrop: register my store\nStore: ${name}\nWallet: ${wallet}\nTime: ${new Date(signedAt).toISOString()}`;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (!STORES_URL) throw new Error('The store list needs the Tapdrop proxy, which this build doesn’t use.');
  const res = await fetch(`${STORES_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: API_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) {
    // Pesannya sudah siap dibaca pengguna. Kodenya sengaja bukan di `status`: friendlyError membaca itu
    // sebagai galat harga/swap. 404 = proxy yang dipakai belum punya daftar toko.
    const message =
      res.status === 404 ? 'The store list isn’t available yet.' : (data?.error ?? `The store list didn’t answer (${res.status}).`);
    throw Object.assign(new Error(message), { httpStatus: res.status });
  }
  return data;
}

export async function listStores(): Promise<ListedStore[]> {
  return (await call<{ stores: ListedStore[] }>('')).stores;
}

export async function loadMyStore(wallet: string): Promise<ListedStore | null> {
  return (await call<{ store: ListedStore | null }>(`/mine?wallet=${wallet}`)).store;
}

const keyName = (wallet: string) => `tapdrop.store-key.${wallet}`;

async function deviceKey(wallet: string): Promise<{ key: string; isNew: boolean }> {
  const saved = await SecureStore.getItemAsync(keyName(wallet)).catch(() => null);
  if (saved) return { key: saved, isNew: false };
  const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  await SecureStore.setItemAsync(keyName(wallet), key);
  return { key, isNew: true };
}

/** Daftar atau ubah toko. Wallet cuma dibuka kalau server belum mengenal HP ini. */
export async function saveStore(wallet: string, store: StoreInfo, sign: SignText): Promise<ListedStore> {
  const { key, isNew } = await deviceKey(wallet);
  const { name, type, address, lat, lng, open } = store;
  const body = { wallet, key, store: { name: name.trim(), type, address: address.trim(), lat, lng, open } };
  if (!isNew) {
    try {
      return (await call<{ store: ListedStore }>('/save', body)).store;
    } catch (e) {
      if ((e as { httpStatus?: number }).httpStatus !== 401) throw e;
    }
  }
  const signedAt = Date.now();
  const signature = Buffer.from(await sign(storeMessage(wallet, body.store.name, signedAt))).toString('base64');
  return (await call<{ store: ListedStore }>('/save', { ...body, signedAt, signature })).store;
}

export async function removeStore(wallet: string, store: StoreInfo, sign: SignText): Promise<void> {
  const { key } = await deviceKey(wallet);
  try {
    await call('/remove', { wallet, key });
  } catch (e) {
    if ((e as { httpStatus?: number }).httpStatus !== 401) throw e;
    // HP ini belum dikenal (mis. habis pasang ulang): daftarkan key-nya dengan tanda tangan, lalu hapus.
    await saveStore(wallet, store, sign);
    await call('/remove', { wallet, key });
  }
}

/** Posisi HP sekarang. Minta izin lokasi kalau belum ada. */
export async function currentPlace(): Promise<Place> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Location permission is off. Allow it for Tapdrop in Android settings.');
  }
  try {
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: coords.latitude, lng: coords.longitude };
  } catch {
    throw new Error('Couldn’t read your location. Turn on Location on the phone and try again.');
  }
}

/** Jarak lurus dalam km (haversine). */
export function distanceKm(a: Place, b: Place) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(km: number) {
  if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

export const mapsUrl = ({ lat, lng }: Place) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
