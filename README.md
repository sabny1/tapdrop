<div align="center">

<img src="assets/icon.png" width="96" alt="Tapdrop logo" />

# Tapdrop

**Tap or scan to pay with crypto. The merchant always receives USDC.**

NFC and QR payments on Solana for Android phones and the Seeker. The merchant's phone is the payment terminal,<br/>
prices can be typed in local currency, and the buyer approves once in their own wallet.

**[⬇ Download the APK](https://github.com/sabny1/tapdrop/releases/latest/download/tapdrop.apk)** &nbsp;·&nbsp; **[▶ Demo video](#demo-video)** &nbsp;·&nbsp; **[Try it in 5 minutes](#try-it-in-5-minutes)**

Solana Pay · Mobile Wallet Adapter · Seeker Connect · NFC card emulation · QR · CoinGecko API · Jupiter

</div>

> [!IMPORTANT]
> The release APK runs on **Solana mainnet** and moves **real funds**, so try it with small amounts (there is a 0.01 USDC test charge below). Pay in **USDC**, or in SOL, SKR or another liquid SPL token, which Jupiter swaps to USDC in the same transaction. A devnet build with free test tokens is one setting away: see [Devnet and mainnet](#devnet-and-mainnet).

## Contents

- [What Tapdrop does](#what-tapdrop-does)
- [Screenshots](#screenshots)
- [Demo video](#demo-video)
- [Try it in 5 minutes](#try-it-in-5-minutes): install the APK, fund a wallet, pay
- [How a payment works](#how-a-payment-works): flow diagram
- [Architecture](#architecture)
- [Business model](#business-model): money flow diagram
- [How CoinGecko API is used](#how-coingecko-api-is-used)
- [How Solana Mobile is used](#how-solana-mobile-is-used)
- [Hackathon checklist](#hackathon-checklist)
- [Run from source](#run-from-source)
- [Configuration](#configuration)
- [Devnet and mainnet](#devnet-and-mainnet)
- [Security](#security)
- [Project structure](#project-structure)
- [Limitations and roadmap](#limitations-and-roadmap)

## What Tapdrop does

Paying with crypto at a counter is still clumsy. The shop needs a printed QR stand or a terminal, the buyer has to hold the exact token the shop asks for, and nobody knows what 2.5 USDC is in local money. Tapdrop turns it into a tap, or a scan, between two phones.

- **The merchant's phone is the terminal.** On **Receive**, type a price in USDC or in the local currency (tap the unit to switch; CoinGecko's rate turns it into the USDC to charge), add an optional note and tap **Charge**. The phone now answers NFC like a payment tag: no card reader needed. The same charge is also on screen as a QR code, for a phone that won't connect or a wallet that scans Solana Pay. An NFC sticker works too, with a fixed amount or without one.
- **The buyer approves once.** On **Pay**, tap **Tap to pay** and hold the phones back to back, or tap **Scan QR**. Tapdrop shows the price in USDC and in local money, the buyer picks what to pay with and approves one transaction in their wallet. On mainnet that can be SOL, SKR, JUP, BONK or any other liquid SPL token: once CoinGecko confirms the token is liquid, the same transaction swaps it into exactly the USDC the merchant asked for.
- **Settled in seconds, in USDC.** The merchant's screen flips to **Payment received** as soon as the transfer is confirmed on-chain. Both phones get a notification and a receipt in **History**.
- **Set up in seconds:** three short slides on first launch, then your name or store name and your local currency (14 to choose from). Both can be changed later in **Profile**.
- **Around it:** a History tab with receipts, and an Assets page with live CoinGecko prices and charts, the 24h change in dollars and in your currency, and a **Hide** button for when someone is looking over your shoulder. A 1% merchant fee is collected inside the same transaction (see [Business model](#business-model)).
- **Find a shop that takes it:** a merchant lists a fixed store (name, what they sell, address and the spot on the map) under **Profile → My store**, and switches it **Open** or **Closed**. Buyers see **Nearby merchants** (on **Pay** or in **Profile**), sorted by distance, with directions in Google Maps.

**Why it only makes sense on a phone:** the tap is NFC (reader mode on the buyer's phone, card emulation on the merchant's), the keys stay in the wallet app on the device (Mobile Wallet Adapter, Seed Vault on Seeker), and the result arrives as a phone notification.

## Screenshots

Real screens from a 3,000 IDR payment on mainnet.

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/3-receive.png" width="220" alt="Receive tab with a price in rupiah" /></td>
    <td align="center"><img src="docs/screenshots/5-qr.png" width="220" alt="Merchant screen ready to tap, with a QR code" /></td>
    <td align="center"><img src="docs/screenshots/1-pay.png" width="220" alt="Pay tab with Tap to pay and Scan QR" /></td>
  </tr>
  <tr>
    <td align="center"><b>Receive</b><br/>price in local currency</td>
    <td align="center"><b>Ready to tap</b><br/>NFC, or scan the code</td>
    <td align="center"><b>Pay</b><br/>Tap to pay or Scan QR</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/2-confirm-payment.png" width="220" alt="Confirm payment screen paying with SOL" /></td>
    <td align="center"><img src="docs/screenshots/4-receipt.png" width="220" alt="Payment received on the merchant phone" /></td>
    <td align="center"><img src="docs/screenshots/6-assets.png" width="220" alt="Assets page with the Hide button" /></td>
  </tr>
  <tr>
    <td align="center"><b>Confirm payment</b><br/>pay with SOL, swapped to USDC</td>
    <td align="center"><b>Payment received</b><br/>99% to the merchant, 1% fee</td>
    <td align="center"><b>Assets</b><br/>live prices, Hide balances</td>
  </tr>
</table>

## Demo video

▶ **[Watch the demo video on X](https://x.com/Tapdrop_/status/2130992418338324793)** (under 3 minutes): a real payment on mainnet, by NFC tap and by QR code.

## Try it in 5 minutes

```mermaid
flowchart LR
    A["Install<br/>tapdrop.apk"] --> B["Wallet with a little SOL<br/>+ USDC, SOL or SKR"] --> C["Connect<br/>in Tapdrop"] --> D["Charge on Receive,<br/>tap or scan on Pay"] --> E["Receipt<br/>in History"]
```

### What you need

- **An Android phone with Android 7.0 or newer** and a 64-bit ARM chip (`arm64-v8a`), like Seeker and nearly every phone from recent years. NFC is needed for the tap. Without NFC you can still **Scan QR**; on an emulator, pay a pasted link ([one phone or an emulator](#one-phone-or-an-emulator)).
- **A Mobile Wallet Adapter wallet on mainnet:** on a Seeker, Seed Vault Wallet (Tapdrop opens it directly); on other phones, Phantom or Solflare.
- **A little real money** on the buyer's wallet: about 0.01 SOL for the network fee and any token-account rent, plus the price in USDC, or in SOL, SKR or another liquid SPL token. The merchant's wallet needs nothing.

### 1. Install the APK

1. On the phone, open the **[latest release](https://github.com/sabny1/tapdrop/releases/latest)** and download **`tapdrop.apk`**.
2. Open the downloaded file. If Android asks, allow your browser or file manager to **install unknown apps**, then tap **Install**.
3. If Google Play Protect warns about an unknown app, tap **More details → Install anyway**. The APK is built from this repository with EAS Build; it is not on Google Play.
4. Turn **NFC** on in the phone's settings.

From a computer with USB debugging: `adb install tapdrop.apk`. If a development build of Tapdrop is already installed, uninstall it first: it has the same package name but a different signing key, so Android refuses to replace it.

### 2. Fund the buyer's wallet

This is mainnet, so keep it small. Put about 0.01 SOL on the buyer's wallet for network fees, plus a few cents to a few dollars of USDC, or of SOL, SKR or another liquid token to try a swap. Tapdrop shows the wallet's address on **Profile → Copy address**.

### 3. Connect

Open Tapdrop. After the short intro:

- on a **Seeker**, tap **Continue with Seeker** (Seed Vault Wallet), or **Use another wallet**;
- on **other phones**, tap **Connect wallet**. Android asks which wallet to use if you have more than one.

Approve the connection in your wallet; it shows **Tapdrop**. On first launch, swipe through the three slides, enter your name or store name and pick your local currency, then allow the camera (for **Scan QR**) and notifications (for payment alerts). Both permissions are optional. Tapdrop opens on **Pay** with **MAINNET** in the header, and never sees your private keys.

### 4. Pay with two phones

Both phones need the APK and a connected wallet.

| | Merchant phone | Buyer phone |
|---|---|---|
| 1 | **Receive** → type `1` (tap the unit to type in local currency instead) → optionally **Add a note** → **Charge**. The screen says **Ready to tap** and shows a QR code. | |
| 2 | | **Pay** → **Tap to pay**, then hold the backs of the two phones together. Or tap **Scan QR** and point the camera at the merchant's screen. |
| 3 | After a tap, switches to **Invoice sent**. | **Confirm payment** shows the price in USDC and in local money, and the note. Under **Pay with**, pick **USDC**, or SOL or SKR to try a swap (the screen then shows **Max *token* spent**) → **Pay 1 USDC** → approve in the wallet. |
| 4 | **Payment received**: **+0.99 USDC**, **Charged 1 USDC**, **Tapdrop fee (1%) 0.01 USDC**, and a notification. | **Payment successful**, and a notification. |

Both payments then appear in **History**. Tap one for its receipt and **View on Solana Explorer ↗**.

The merchant phone needs NFC card emulation (HCE), which most Android phones with NFC have. Without it, **Charge** shows the QR code only, and **Write to sticker** still works: use an NTAG215 or NTAG216 sticker, because a Tapdrop link (about 250 to 325 bytes) doesn't fit on an NTAG213 (144 bytes).

### One phone or an emulator

A ready-made test charge of 0.01 USDC (one real cent), payable to Tapdrop's demo wallet:

```text
solana:ExDgxvaAMG4rtt86pjRcufiTW31SVpwSyaQ2QGcui83T?amount=0.01&spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&reference=GVMAyLJBYHzEdHPoUvzKDwiNwrepXUYtbTj6DG6bYcjV&label=Tapdrop%20demo&message=README%20test
```

On **Pay**, open **No sticker yet?**, paste the link and tap **Use this link**. Then pick **USDC** → **Pay 0.01 USDC** → approve in the wallet.

To make your own charge on one phone with NFC: a wallet can't pay itself, so on **Receive** tap **Edit** next to *Funds go to* and paste a second address of yours (for example a second account in your wallet app). Start the charge, tap **Share / copy link**, and paste it on **Pay** under **No sticker yet?**. An emulator has no NFC, so it can't create charges; use the link above. The APK contains only `arm64-v8a` code, so on an emulator use an arm64 system image, or an x86_64 image with Android 11 or newer, which can run ARM apps through translation.

### If the tap doesn't connect

- Skip the tap: **Scan QR** on **Pay** reads the code on the merchant's screen.
- Tap **Tap to pay** on the buyer's phone before the phones touch. Tapdrop only reads while it is scanning.
- Keep the merchant's charge on screen with Tapdrop open. The phone stops answering when Tapdrop goes to the background.
- Hold the phones back to back for a second, both unlocked and with NFC on. NFC antennas sit in different places, so slide the phones a little.
- On Xiaomi, Redmi and POCO phones, set **NFC → Secure element position → HCE wallet**. Tapdrop shows this tip if no phone has read the charge after 12 seconds.

## How a payment works

```mermaid
sequenceDiagram
    autonumber
    actor M as Merchant
    participant MP as Merchant phone
    participant BP as Buyer phone
    participant W as Buyer wallet (MWA)
    participant P as Tapdrop proxy
    participant S as Solana
    M->>MP: Amount and note, then Charge
    Note over MP: Card emulation (HCE) offers a Solana Pay link with<br/>merchant, amount, USDC, references, store and note
    BP->>MP: Tap to pay, phones back to back (NFC reader mode)
    MP-->>BP: solana transfer request
    BP->>P: USDC price in local money
    P-->>BP: CoinGecko simple/price
    alt Pays with USDC
        Note over BP: Plan is USDC to the merchant and to the fee wallet, no swap
    else Pays with another token (mainnet build)
        BP->>P: Liquidity check and ExactOut quote
        P-->>BP: CoinGecko 24h volume, Jupiter route
        Note over BP: Plan is swap, then pay the exact USDC
    end
    BP->>W: One transaction to approve
    W->>S: Signed and sent by the wallet
    S-->>BP: Confirmed, Payment successful + notification
    loop every 1.5 s
        MP->>S: Look up the charge reference
    end
    S-->>MP: Transfer found, USDC amounts checked
    MP-->>M: Payment received + notification
```

1. **Charge.** **Receive** builds a standard Solana Pay transfer request: `solana:<merchant>?amount=…&spl-token=<USDC>&reference=<random key>&reference=<fee wallet>&label=<store>&message=<note>`. A fresh random reference identifies the charge. The fee wallet, as a second reference, marks it as a Tapdrop charge.
2. **Tap.** The merchant phone answers NFC as a read-only NFC Forum Type 4 tag (`modules/tap-terminal`). It only does so while the charge is on screen and Tapdrop is in the foreground. The buyer's phone reads it in NFC reader mode, or reads a sticker the same way.
3. **Check.** The buyer's Tapdrop accepts only transfer requests for USDC on its own cluster, with at most 6 decimals and an amount above 0. A charge to the buyer's own wallet opens **Confirm payment** but can't be paid (**Can’t pay your own wallet**).
4. **Review.** **Confirm payment** shows the price in USDC and in local money (CoinGecko), the store, the note and the buyer's tokens. Paying with USDC needs no swap: the USDC goes straight from the buyer's account. Paying with another token on mainnet first passes the CoinGecko liquidity check (listed, at least $100,000 of 24h volume), then gets a Jupiter ExactOut quote for exactly the price (at most 2% price impact, 0.5% slippage). The most it can cost is shown as **Max *token* spent** before signing.
5. **Sign once.** One versioned transaction: [swap] → create the merchant's USDC account if missing → 99% to the merchant, with the references → create the fee wallet's USDC account if missing → 1% to the fee wallet. With a swap, Jupiter's setup instructions come first and its cleanup (for example unwrapping leftover SOL) comes last. The buyer pays the network fee and any account rent. The wallet signs and sends it (Mobile Wallet Adapter `signAndSendTransactions`), so it is all one approval. Both transfers land or neither does.
6. **Settle.** The buyer's phone waits for confirmation. The merchant's phone looks up the reference every 1.5 seconds and reads the transaction. It accepts the full price, or 99% when the fee wallet received the 1% in the same transaction. Underpayments are ignored.
7. **Remember.** Solana Pay transfers don't carry the store name or the note on-chain, so both phones save them locally for History.

## Architecture

```mermaid
flowchart LR
    subgraph phone["Android phone"]
        hce["tap-terminal<br/>HCE service"]
        app["Tapdrop app<br/>Expo + React Native"]
        wallet["Wallet app<br/>Seed Vault · Phantom · Solflare"]
    end
    hce --- app
    app <-->|Mobile Wallet Adapter| wallet
    app -->|prices, quotes| proxy["Cloudflare Worker proxy<br/>holds the API keys"]
    proxy --> cg["CoinGecko API"]
    proxy --> jup["Jupiter API"]
    app -->|balances, payment lookup| rpc["Solana RPC"]
    wallet -->|signed transaction| rpc
```

- **No backend database and no custom on-chain program.** Payments are standard SPL token transfers, History is read from the chain, and store names and notes stay on the phone.
- **Two small native Android modules** (Expo Modules API): `modules/tap-terminal` (card emulation) and `modules/wallet-detect` (finds installed wallets and verifies wallet links).
- **One proxy** (`proxy/worker.js`) keeps the CoinGecko and Jupiter API keys off the phone.
- **Store list:** the same Worker keeps the stores in a Cloudflare Durable Object (SQLite, available on the free plan). The list is public: name, type, address, location and open or closed. It never includes wallet addresses, and a buyer's location stays on their phone.

## Business model

Tapdrop charges the **merchant 1%** of each payment made between Tapdrop apps, like the fee a shop pays for card payments, but with no terminal to rent. The buyer pays exactly the price.

```mermaid
flowchart LR
    buyer["Buyer pays the price<br/>2.50 USDC<br/>(or, on mainnet, a token swapped to USDC)"]
    tx{{"One atomic<br/>Solana transaction"}}
    merchant["Merchant<br/>2.475 USDC (99%)"]
    fee["Tapdrop fee wallet<br/>0.025 USDC (1%)"]
    buyer --> tx
    tx -->|99%| merchant
    tx -->|1% fee| fee
```

When the fee applies:

```mermaid
flowchart TD
    start(["Buyer's Tapdrop reads a charge"]) --> marked{"Does the link carry<br/>Tapdrop's fee wallet<br/>as a reference?"}
    marked -->|No, another Solana Pay link| full["Merchant gets 100%<br/>no fee"]
    marked -->|Yes, a Tapdrop charge| self{"Is the merchant or the buyer<br/>the fee wallet itself?"}
    self -->|Yes| full
    self -->|No| split["Merchant gets 99%<br/>Tapdrop gets 1%<br/>in the same transaction"]
```

| | Buyer | Merchant | Tapdrop |
|---|---|---|---|
| **Pays** | The price, the network fee, and the rent for a missing USDC account (about 0.002 SOL each). When paying with another token: the swap's price impact (at most 2%) plus up to 0.5% slippage, never more than the **Max *token* spent** shown before signing. | 1% of each Tapdrop payment. | CoinGecko and Jupiter API plans, the proxy, an RPC. |
| **Gets** | Pays with what they hold (on mainnet; a devnet build pays in USDC only), sees the price in local money, gets a receipt and a notification. | USDC within seconds and no hardware. On mainnet, accepts tokens it never has to hold. Payments are final (no chargebacks), with History and receipts. | 1% of the volume, paid on-chain into its fee wallet. |

- **Example:** a 2.50 USDC charge pays the merchant 2.475 USDC and Tapdrop 0.025 USDC. The fee is 1% of the amount in USDC's smallest unit (0.000001), rounded half up, so charges under 0.00005 USDC carry no fee.
- **What each side sees:** the buyer sees only the price. The merchant sees **Charged 2.5 USDC** and **Tapdrop fee (1%) 0.025 USDC** on the paid screen, and the fee again on the History receipt.
- **Open by design:** a Tapdrop charge is still a standard Solana Pay link. Another wallet that supports Solana Pay transfer requests, including `reference`, can pay it in full, with no fee, and the merchant's phone accepts that too. The fee is collected by the buyer's Tapdrop app, not enforced by a program.
- **Verifiable:** the fee wallet is [`ExDgxvaAMG4rtt86pjRcufiTW31SVpwSyaQ2QGcui83T`](https://explorer.solana.com/address/ExDgxvaAMG4rtt86pjRcufiTW31SVpwSyaQ2QGcui83T). Each Tapdrop payment shows both transfers on Solana Explorer.

## How CoinGecko API is used

CoinGecko turns crypto amounts into prices people understand, and on mainnet builds checks that a token is listed and liquid enough to accept.

| What | CoinGecko endpoint | Where you see it |
|---|---|---|
| Local value of USDC amounts (“≈ 6.05 SGD”) | `/simple/price` (USDC in the local currency) | **Pay** (USDC balance), **Receive** while typing an amount, **Confirm payment**, **Payment successful**, **History** and receipts, **Profile** |
| Liquidity gate before a swap: listed and at least $100k of 24h volume (mainnet build) | `/simple/token_price/solana` with 24h volume | **Confirm payment** → pick a token other than USDC → **✓ Liquidity check passed** |
| Token names, logos and top pools | `/onchain/networks/solana/tokens/multi` | **Profile → All assets** |
| Market price, 24h change, market cap, volume | `/simple/price` with market data | **All assets** and each coin's page |
| DEX price and liquidity of long-tail tokens | `/onchain/simple/networks/solana/token_price` | **All assets → Other tokens**, with a **Low liquidity** label under $10k |
| Price charts (24H, 7D, 30D) | `/coins/{id}/market_chart`, or `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` for the token's top pool | **All assets** → tap a coin, drag along the chart |

- **Attribution:** every screen that shows CoinGecko data has **Powered by CoinGecko API** next to it, linking to [coingecko.com/en/api](https://www.coingecko.com/en/api/). On the Assets, coin and History pages, numbers Tapdrop computes (totals, the 24h change of your holdings, chart Change, High and Low, ≈ values) are labelled as Tapdrop's.
- **No key in the app:** the app calls the Tapdrop proxy, which adds the key from a Cloudflare secret and accepts only these endpoints with checked parameters.
- **On mainnet (the APK)** the liquidity gate runs before every payment in a token other than USDC. A devnet build pays in USDC only, so the gate never runs there; local prices work either way. The Assets page always reads the wallet on **mainnet**, where coins have market prices.

<details>
<summary>Caching, refresh and limits</summary>

- The local rate is cached for 60 seconds and shared by every screen, so switching tabs doesn't call the API again. Pull down to refresh.
- The Assets page looks up at most 60 tokens (SOL and well-known coins first), batching up to 30 tokens or 50 coins per call, so loading it usually takes 2 to 5 calls. Coins listed on CoinGecko use the market price and count toward the total. Tokens priced only from a DEX pool are shown but left out of the total, because a pool price is easy to fake. Tokens beyond 60 are listed as **Not checked**.
- Charts stay fresh for 60 seconds (24H), 5 minutes (7D) and 30 minutes (30D), in the app and in the proxy.
- The proxy caches each answer in Worker memory for 60 seconds (charts as above), so users served by the same Worker isolate share it, and it serves the last good answer for up to 10 more minutes while CoinGecko is failing.
- Per Worker isolate (the counters live in memory), it allows 60 requests a minute per client (one IP, or one IPv6 /64) and at most 30 upstream calls a minute per API. Assets calls stop early, so payments always keep their share.
- Demo and Pro (or Analyst) keys both work: `COINGECKO_PLAN` picks the host, and the proxy switches by itself when CoinGecko reports a key for the other host (error 10010 or 10011).

</details>

## How Solana Mobile is used

- **Built on the official Solana Mobile template.** The wallet layer comes from the `expo-web3js-wallet` template (`npx solana-mobile@latest create`): `MobileWalletProvider` and `useMobileWallet` from `@wallet-ui/react-native-web3js`, React Query, the Metro config and the EAS build profiles (`src/components/app-providers.tsx`, `metro.config.js`, `eas.json`). Tapdrop replaces the template's sign-in screen and network switcher with its own login and one fixed network per build.
- **Mobile Wallet Adapter, connect:** login is an MWA `authorize` on `solana:mainnet` (`solana:devnet` on a devnet build). The session is cached encrypted with `expo-secure-store`, so you stay signed in. **Log out** clears it.
- **Mobile Wallet Adapter, sign:** each payment reopens the wallet with the saved auth token (and asks for a fresh authorization if the wallet rejects it), then calls `signAndSendTransactions` once with `minContextSlot`. The wallet signs and broadcasts; Tapdrop never holds a private key.
- **Account guard:** if the wallet answers with a different account than the one signed in to Tapdrop, nothing is sent and Tapdrop asks you to switch accounts.
- **Mobile Wallet Adapter, sign message:** listing a store is signed by the merchant's wallet (`signMessages`), so nobody else can list or change a store for that wallet. No funds move. After that, changes such as open or closed use a random key kept on that phone.
- **Seeker Connect:** on a Seeker, **Continue with Seeker** opens Seed Vault Wallet directly through the Solana Mobile App Link `https://connect.solanamobile.com`, passed to MWA as its `baseUri`, with no wallet chooser. `modules/wallet-detect` first checks that Android resolves this link to an installed MWA wallet, so it never opens a browser. The wallet's own App Link is remembered, so later payments reopen the same wallet.
- **Seed Vault:** on a Seeker, keys stay in Seed Vault and every payment is approved in Seed Vault Wallet.
- **NFC both ways:** the merchant phone becomes a payment tag with Android Host Card Emulation (AID `D2760000850101`, an NFC Forum Type 4 tag). The buyer's phone reads it in NFC reader mode, which `react-native-nfc-manager` also uses to read and write stickers.
- **Phone-native feedback:** haptics on the tap and local notifications for **Payment received** and **Payment successful** (`expo-notifications`, Android channel *Payments*).
- **SKR:** Seeker's SKR token is recognized and priced first on the Assets page. It is a standard SPL token, so on a mainnet build a Seeker owner can pay a USDC charge with SKR, subject to the same liquidity checks as any other token.

## Hackathon checklist

| Requirement | Tapdrop |
|---|---|
| Native Android app, built during the hackathon | Expo SDK 58 and React Native 0.88, with two native Android modules. First commit: 4 Dec 2026 (UTC). |
| Official Solana Mobile template | Wallet layer from `expo-web3js-wallet`. See [How Solana Mobile is used](#how-solana-mobile-is-used). |
| Working wallet flow (MWA or Seeker Connect) | Connect is an MWA `authorize` (through Seeker Connect on a Seeker). Sign is one `signAndSendTransactions` per payment. |
| CoinGecko API at the core, attributed | Local prices, the swap liquidity gate, and Assets prices and charts, each with **Powered by CoinGecko API**. See [How CoinGecko API is used](#how-coingecko-api-is-used). |
| No API key in the APK | The keys live in the proxy. Metro refuses to bundle key-like values. See [Security](#security). |
| Works on devnet or mainnet | The APK runs on mainnet with real funds. One setting builds a devnet version with free test tokens. See [Devnet and mainnet](#devnet-and-mainnet). |
| Public repo, installable APK, demo video | This repository, [the latest release](https://github.com/sabny1/tapdrop/releases/latest) and the [demo video](#demo-video). |
| README with setup steps, `.env.example` and screenshots | [Try it in 5 minutes](#try-it-in-5-minutes), [Run from source](#run-from-source), [`.env.example`](.env.example), [Screenshots](#screenshots). |

## Run from source

You need Node.js 22 (22.13+), 24 (24.3+) or 26+, JDK 17 or newer, the Android SDK (`ANDROID_HOME`), and an Android phone with USB debugging (and NFC for the tap). Tapdrop is Android-only.

```bash
git clone https://github.com/sabny1/tapdrop.git
cd tapdrop
npm install
cp .env.example .env        # Windows: copy .env.example .env
npx expo run:android
```

This makes a development build and installs it over USB. If the release APK is installed, uninstall it first (`adb uninstall com.anonymous.tappay`): both use the same package name but different signing keys, so Android refuses to replace it. Expo Go can't run Tapdrop, because NFC, card emulation and the wallet adapter need native code.

Without a proxy URL the app calls CoinGecko and Jupiter directly with no key: payments and local prices still work (heavily rate limited), but CoinGecko refuses keyless calls to its on-chain endpoints, so the Assets page can't name or price most tokens. To use the hosted proxy instead of deploying your own, set `EXPO_PUBLIC_API_PROXY_URL=https://tapdrop-proxy.tapdrop.workers.dev` in `.env`.

On Windows, `powershell -ExecutionPolicy Bypass -File scripts\android.ps1` runs the same build. It fills in `JAVA_HOME` (default `C:\Program Files\jdk-24.0.2`) and `ANDROID_HOME` (default `%LOCALAPPDATA%\Android\Sdk`) only when they aren't set, so set `JAVA_HOME` yourself if your JDK is elsewhere.

Checks: `npm run typecheck` and `npm run lint`.

### Build the APK with EAS

```bash
npx eas-cli@latest build -p android --profile preview
```

- `preview` makes the installable APK, and `production` makes an Android App Bundle for stores.
- EAS doesn't read `.env`. The `EXPO_PUBLIC_*` values for EAS builds are in `eas.json`.
- In a fork, delete `"projectId"` under `extra.eas` in `app.json`, then run `npx eas-cli@latest init` to create your own EAS project. `app.json` points to this repository's EAS project, and `eas init` keeps an ID that is already there.
- The APK is built for `arm64-v8a` only (`plugins/withAndroidAbis.js`, set in `app.json`). Compiling the native code for all four Android ABIs ran past the free plan's 45-minute build limit. Add ABIs in that plugin's `abis` option if you need them.
- Native C++ builds run one module at a time (`plugins/withNativeBuildLimit.js`). When Gradle compiled Skia, Reanimated, Worklets and the other native modules all at once, the 16 GB EAS build worker ran out of memory and the compiler was killed. The same plugin keeps R8 (minify) from running alongside a native build, compiles release C++ without debug info (`-g0`; the APK's native libraries are stripped anyway), and caps the Kotlin daemon heap at 2 GB.
- Release builds skip R8 minification (`plugins/withoutReleaseMinify.js`), so the build never runs R8 alongside a native compile on the EAS worker.

### Deploy your own proxy

Keys never go in `.env`: every `EXPO_PUBLIC_*` value ends up inside the APK. They live in the proxy, which runs on a free Cloudflare account. Run these from `proxy/`:

```bash
cd proxy
npx wrangler login
npx wrangler deploy
npx wrangler secret put COINGECKO_API_KEY
npx wrangler secret put JUPITER_API_KEY   # optional: higher Jupiter limits for mainnet swaps
```

- For a Pro or Analyst CoinGecko key, set `COINGECKO_PLAN` to `pro` in `proxy/wrangler.jsonc` before deploying.
- Put the URL that `wrangler deploy` prints into `.env` (and into `eas.json` for EAS builds) as `EXPO_PUBLIC_API_PROXY_URL`.
- Opening that URL in a browser shows whether each key is set, never the key itself. The API routes need the `x-tapdrop-client: 1` header that the app sends, so a browser gets 403. The header isn't a secret: it only stops other web pages from using the proxy through their visitors' browsers.
- To allow more traffic, uncomment `COINGECKO_CALLS_PER_MIN` and `JUPITER_CALLS_PER_MIN` in `proxy/wrangler.jsonc`, raise them above the default of 30 calls a minute (within your API plans), and run `npx wrangler deploy` again.

## Configuration

Every setting is optional and documented in [`.env.example`](.env.example). They are read when the app is built.

| Variable | Default | What it does |
|---|---|---|
| `EXPO_PUBLIC_CLUSTER` | `devnet` (the APK sets `mainnet` in `eas.json`) | `mainnet` switches the USDC mint, the wallet's chain and the default RPC, and turns on token swaps. Any other value means devnet. |
| `EXPO_PUBLIC_RPC_URL` | the cluster's public RPC | Solana RPC for payments, balances and History. |
| `EXPO_PUBLIC_MAINNET_RPC_URL` | the public mainnet RPC (on a mainnet build, `EXPO_PUBLIC_RPC_URL` if set) | RPC for the Assets page, which always reads mainnet. |
| `EXPO_PUBLIC_API_PROXY_URL` | empty: CoinGecko and Jupiter are called directly with no key (rate limited, and CoinGecko's on-chain endpoints used by Assets refuse keyless calls) | Tapdrop proxy. The APK uses `https://tapdrop-proxy.tapdrop.workers.dev`. |
| `EXPO_PUBLIC_LOCAL_CURRENCY` | `sgd` | CoinGecko currency code for local prices, such as `eur`, `jpy` or `usd`. |
| `EXPO_PUBLIC_FEE_WALLET` | empty: no fee | Public address of Tapdrop's fee wallet. Every build should use the same one. |
| `EXPO_PUBLIC_APP_URL` | this repository | Website the wallet shows when you connect. |

RPC URLs that carry an API key are refused: Metro stops the build, because the URL would ship inside the APK.

## Devnet and mainnet

Each build runs on one network, set by `EXPO_PUBLIC_CLUSTER` when it is built. The merchant's and the buyer's phones must be on the same one: a charge for the other network's USDC is refused with a clear message.

| | Devnet | Mainnet (the release APK) |
|---|---|---|
| Money | Free test tokens | Real funds |
| Pay with | USDC | USDC, SOL, or any SPL token that passes the checks (SKR, JUP, BONK, …) |
| CoinGecko liquidity gate + Jupiter swap | Off | On |
| USDC mint | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Wallet chain | `solana:devnet` | `solana:mainnet` |
| Explorer links | `?cluster=devnet` | mainnet |
| Assets page | Reads mainnet | Reads mainnet |

**Build a devnet APK:** in `eas.json`, set `"EXPO_PUBLIC_CLUSTER"` in the `preview` env to `"devnet"`, then build as above. Both builds use the same package name, so on one phone they replace each other. On mainnet you can add a keyless `EXPO_PUBLIC_RPC_URL`; `JUPITER_API_KEY` in the proxy is optional (higher Jupiter limits).

**On mainnet, real money moves:**

- 1% of each Tapdrop charge paid from a Tapdrop app goes to the fee wallet, taken out of the merchant's share; the buyer pays the listed price.
- The buyer pays the network fee and about 0.002 SOL of rent for each missing USDC account.
- A token swap can spend at most the **Max *token* spent** shown before signing.
- A payment that fails on-chain costs only the network fee. A payment that is never confirmed expires safely and can be paid again.

## Security

- **No private keys in the app.** All signing happens in the wallet through Mobile Wallet Adapter. The only key Tapdrop generates is the random public reference of a charge.
- **No API keys in the APK.**
  - The CoinGecko and Jupiter keys are Cloudflare secrets in the proxy.
  - Metro refuses to start if an `EXPO_PUBLIC_*` variable has a key-like name (KEY, SECRET, TOKEN, PASSWORD), or a value that carries a key (`api-key=`, or an RPC URL with a query string or a token in its path).
  - The proxy accepts only the endpoints the app uses, checks every parameter, and rebuilds each upstream request from the checked values, so it can't be used as a general relay for the key.
- **Encrypted session.** The wallet authorization is stored with `expo-secure-store` (Android Keystore), not plain storage.
- **The buyer is protected:**
  - The account guard runs before every payment.
  - Only USDC transfer requests on the app's own network are accepted.
  - Swaps are gated by liquidity, price impact and slippage, with the maximum cost shown before signing.
  - Once the wallet is open, the payment can only be approved or rejected in the wallet.
- **The merchant is protected:** **Payment received** appears only after the merchant's phone has found the charge's reference on-chain and checked the USDC that actually arrived (mint, amount, and the fee wallet's share).

## Project structure

| Path | What's in it |
|---|---|
| `src/app/` | Routes (Expo Router): login, the Pay, Receive, History and Profile tabs, Assets, the coin page, the receipt |
| `src/screens/` | `BuyerScreen` (Pay), `MerchantScreen` (Receive), `HistoryScreen` and `HistoryDetailScreen`, `ProfileScreen`, `AssetsScreen` and `AssetDetailScreen`, `LoginScreen`, `OnboardingScreen` |
| `src/components/app-providers.tsx` | React Query and `MobileWalletProvider` (official template) |
| `src/session.tsx` | Signed-in wallet, balances, login and logout |
| `src/wallet.ts`, `src/walletCache.ts` | MWA authorize, sign and send, Seeker Connect, the account guard, the encrypted session |
| `src/solanaPay.ts` | Solana Pay transfer-request encoder and parser |
| `src/merchant.ts` | Creates charges and watches for the payment |
| `src/payment.ts` | Payable check, the buyer's tokens, the payment plan, transaction building, confirmation |
| `src/fee.ts` | The 1% fee: rate, charge marker, when it applies |
| `src/coingecko.ts` | Every CoinGecko call |
| `src/jupiter.ts` | Jupiter ExactOut quote and swap instructions |
| `src/portfolio.ts` | Assets page: mainnet holdings, price source per coin, totals, charts |
| `src/history.ts`, `src/historyNotes.ts` | History read from the chain, and store names and notes saved on the phone |
| `src/nfc.ts` | NFC reader mode on Pay, and sticker writing |
| `src/components/QrScanner.tsx`, `src/components/QrCode.tsx` | The camera scanner on Pay and the QR code on Receive |
| `src/currency.ts`, `src/profile.ts` | The local currency, the name, first-launch setup and Hide balances |
| `src/stores.ts`, `src/screens/MyStoreScreen.tsx`, `StoresScreen.tsx` | The store list: listing a store, open or closed, nearby merchants |
| `src/notifications.ts` | Local payment notifications |
| `src/config.ts` | Network, USDC mints, RPC, proxy, fee wallet, swap limits |
| `src/errors.ts`, `src/money.ts` | Friendly error messages; money and local-currency formatting |
| `src/ui.tsx`, `src/components/` | Shared UI (including the **Powered by CoinGecko API** credit), the price chart, token logos, tabs |
| `src/IntroSplash.tsx`, `src/effects/` | Water-drop intro and Skia backgrounds |
| `modules/tap-terminal/` | Android HCE service: the merchant phone answers like an NFC tag |
| `modules/wallet-detect/` | Finds installed MWA wallets and verifies wallet App Links |
| `proxy/` | Cloudflare Worker that holds the CoinGecko and Jupiter API keys |
| `plugins/` | Config plugins: Android ABIs for release builds (`arm64-v8a`), one native C++ build at a time (memory), and the Windows CMake path fix |
| `metro.config.js` | The template's Metro config plus the guard that keeps API keys out of the bundle |
| `eas.json` | EAS build profiles (`preview` makes the APK) |

## Limitations and roadmap

**Known limitations:**

- Payments are only noticed while Tapdrop is open. There is no background task or push server.
- Static stickers, which have no amount, aren't watched. Those payments only appear in History.
- Once the wallet is open, the payment can't be cancelled from Tapdrop; reject it in the wallet.
- Tapdrop pays Solana Pay **transfer requests** in USDC only. The `memo` parameter of other apps' links is ignored.
- **Scan QR** needs the camera. If you say no at setup, it asks again when you open it; tapping needs no camera. The camera only reads the code, and nothing is recorded.
- Stores are not verified: anyone with a wallet can list one, anywhere, one per wallet. **Nearby merchants** asks for location only to sort by distance; without it the list is sorted by name.
- Token-2022 tokens can't be used to pay, although the Assets page shows them.
- A price typed in local currency is converted once, when the charge is made: the buyer is charged that USDC amount, even if the rate moves afterwards. The local currency is chosen at setup or in **Profile** (SGD until you pick one).
- On mainnet, a very long Jupiter route can exceed Solana's transaction size limit; Tapdrop doesn't cap the route size yet.

**Next:**

- A dApp Store release, with its own package name and signing key.
- Watching payments in the background.
- Seeker Genesis Token perks.

## License

MIT, see [LICENSE](LICENSE).

## Legal note

Tapdrop is meant for merchants outside Indonesia. In Indonesia, crypto assets can't be used as a means of payment.
