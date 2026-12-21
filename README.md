# Jejak Hujan: 1870 (PWA)

Permainan **Detektif RPG Isometrik Pixel-Art** berlatarkan bandar pelabuhan industri noir tahun 1870. Dibina dengan HTML5 Canvas (2D), CSS3 tulen, dan Vanilla JavaScript (ES6 Modules) — tanpa kebergantungan luaran, sedia dipasang sebagai **Progressive Web App (PWA)** dan berfungsi secara luar talian (*offline-first*).

## Pautan Langsung (Live PWA)
- **Main sekarang:** https://izulkarnain051-ai.github.io/jejak-hujan-1870/

## Ciri-Ciri Utama
- **Konsep "Satu Babak, Satu Tempat" — 5 Babak Penuh:**
  1. **Babak 1:** Lorong Gaslamp *(Pembunuhan Tuan Arthur)*
  2. **Babak 2:** Dermaga Kabus *(Misteri Gudang Pelabuhan)*
  3. **Babak 3:** Hotel Grand Victoria *(Racun di Bilik 304)*
  4. **Babak 4:** Kilang Besi & Stim *(Dandang Panas)*
  5. **Babak 5:** Kripta Kabus Utara *(Dalang Sebenar + Epilog Matahari Terbit)*
- **Enjin Isometrik 2:1 (64×32px):** *Y-sorting* tepat supaya Detektif Armand berjalan di belakang dan hadapan bangunan, lampu gas Victoria (`P-36`) dengan pencahayaan bulat kekuningan, animasi hujan malam, riak lopakan air (`TL-03`/`TL-04`), dan kabus rendah (`TL-20`).
- **Pergerakan 8-Penjuru:** Sprite `48×64px` Detektif Armand dengan animasi *Idle* (2 bingkai), *Walk* (4 bingkai), *Inspect* (3 bingkai), dan *Point/Accuse* (2 bingkai) dalam arah `N, NE, E, SE, S, SW, W, NW`.
- **Skala Penuh GDD:** 24 jubin jalan (`TL-01`–`TL-24`), 30 watak NPC (`NPC-01`–`NPC-30`), dan 100 prop & bukti (`P-01`–`P-100`).
- **Sistem RPG Ringan:** 3 Bintang Emas Kredibiliti setiap babak, XP & kenaikan Pangkat Detektif (*Penyiasat Baharu → Inspektor Muda → Detektif Utama → Legenda Bandar 1870*), Syiling Emas Victoria (`P-94`) untuk informan jalanan, serta auto-simpan `localStorage`.

## Kawalan
- **Papan Kekunci (Desktop):** `WASD` / `Anak Panah` (Gerak 8-penjuru), `E` / `Space` (Siasat / Interaksi), `Esc` (Tutup dialog).
- **Tetikus / Sentuh (Telefon & Tablet):** Klik/sentuh terus peta untuk berjalan & menyiasat, atau gunakan pad sentuh maya 8-penjuru di skrin.

## Pemasangan Sebagai Aplikasi (PWA)
- **Android (Chrome):** Buka pautan langsung, tekan butang **PASANG APP (PWA)** atau menu `⋮` → **Install app / Add to Home screen**.
- **iOS (Safari):** Buka pautan langsung, tekan **Share** → **Add to Home Screen**.
