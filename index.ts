// Polyfill (Buffer, crypto.getRandomValues) harus dimuat sebelum kode app mana pun.
import './src/polyfills';
// Expo Router: semua layar ada di src/app (lihat src/app/_layout.tsx).
import 'expo-router/entry';
