# Tapdrop

Bayar pakai token apa saja dengan tap NFC, merchant menerima USDC. Dibuat untuk Solana Seeker (jalan juga di Android lain yang punya NFC).

```
Stiker NFC (link solana:...)  ──tap──▶  App pembeli
                                         ├─ CoinGecko: kurs lokal + cek volume token
                                         ├─ Jupiter: quote ExactOut token → USDC + cek dampak harga
                                         └─ 1 transaksi: swap → transfer USDC ke merchant (+ reference)
                                                 │ ditandatangani wallet lewat Mobile Wallet Adapter
                                                 ▼
                                         Merchant menerima USDC (mode Merchant mendeteksi lewat reference)
```

## Struktur

| File | Isi |
|---|---|
| `src/solanaPay.ts` | Encode/parse link Solana Pay (transfer request) |
| `src/coingecko.ts` | Kurs USDC → mata uang lokal, cek volume 24 jam token |
| `src/jupiter.ts` | Quote ExactOut + instruksi swap |
| `src/payment.ts` | Daftar token di wallet, validasi, rakit transaksi |
| `src/wallet.ts` | Mobile Wallet Adapter (connect, sign & send) |
| `src/nfc.ts` | Baca/tulis stiker NFC |
| `src/merchant.ts` | Buat tagihan, tunggu pembayaran masuk |
| `src/screens/*` | Layar Pembeli dan Merchant |

## Merchant perlu apa?

Cukup **alamat wallet Solana** dan **stiker NFC** berisi link Solana Pay. Merchant tidak wajib install app ini. Mode Merchant di app cuma membantu menulis stiker dan melihat pembayaran masuk.

## Persiapan (sekali saja)

1. **JDK 17.** Java di laptop sekarang versi 8, terlalu lama untuk build Android. Paling gampang pakai JDK bawaan Android Studio, lalu set `JAVA_HOME` ke `C:\Program Files\Android\Android Studio\jbr`.
2. **`ANDROID_HOME`** ke `%LOCALAPPDATA%\Android\Sdk` (SDK-nya sudah ada di laptop).
3. HP Android dengan NFC, **USB debugging** aktif, dan wallet yang mendukung Mobile Wallet Adapter (di Seeker sudah ada Seed Vault; di HP lain bisa Phantom/Solflare). Set wallet ke **devnet**.
4. `copy .env.example .env`, lalu isi `EXPO_PUBLIC_MERCHANT_WALLET`.

## Jalankan

```powershell
npm install
npx expo run:android
```

Ini membuat *development build* dan memasangnya ke HP lewat USB. Expo Go tidak bisa dipakai karena NFC dan wallet adapter butuh kode native.

## Alur demo di devnet

1. Isi wallet pembeli: SOL devnet dari https://faucet.solana.com dan USDC devnet dari https://faucet.circle.com.
2. HP A, tab **Merchant**: isi nominal → "Tulis ke stiker NFC" → tempel ke stiker kosong (NTAG213/215).
3. HP B, tab **Pembeli**: "Tap untuk bayar" → tempel ke stiker → hubungkan wallet → pilih USDC → Bayar.
4. HP A berubah jadi "Lunas ✓".

Cuma punya satu HP? Tulis stikernya dulu, batalkan, lalu pindah ke tab Pembeli. Atau tempel link `solana:` di kolom tes.

## Devnet vs mainnet

Jupiter tidak ada di devnet, jadi **di devnet bayar cuma bisa pakai USDC**. Swap token apa saja dan cek likuiditas aktif kalau `EXPO_PUBLIC_CLUSTER=mainnet`. Untuk video demo final, pakai mainnet dengan nominal kecil (mis. 0.10 USDC) dan RPC sendiri, karena RPC publik mainnet sering kena rate limit.

## Catatan hukum

Ditujukan untuk merchant di luar Indonesia. Di Indonesia, aset kripto tidak boleh dipakai sebagai alat pembayaran.
