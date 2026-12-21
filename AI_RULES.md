# AI_RULES.md — Protokol Seni Bina & Sumber Kebenaran Tunggal

Projek: **Jejak Hujan: 1870** (Isometric Pixel-Art Detective RPG Progressive Web App)

## 1. Peraturan Mutlak (Constraint Contract)

| Dimensi Kawalan | Peraturan Wajib (DO) | Larangan Keras (DO NOT) |
| :--- | :--- | :--- |
| **Timbunan Teknologi** | Gunakan HTML5 Canvas (2D), CSS3 tulen, dan Vanilla JavaScript (ES6 Modules) tanpa kebergantungan luaran. | Dilarang memasang rangka kerja berat (React, Phaser, Three.js, npm packages) atau CDN luaran. |
| **Pengurusan Aset** | Pemuat aset (`js/assets.js`) wajib menyediakan *procedural fallback* jika mana-mana fail PNG/WAV gagal dimuatkan. | Dilarang membiarkan permainan ranap dengan ralat `404 Image Not Found`. |
| **Skala Isometrik** | Kunci pemalar `TILE_W = 64`, `TILE_H = 32` (nisbah 2:1), sprite `48×64` px dengan anchor `(24, 60)` dan `imageSmoothingEnabled = false`. | Dilarang menggunakan *anti-aliasing* atau nombor ajaib bagi pengiraan Y-sorting. |
| **Konsep Teras** | "Satu Babak, Satu Tempat" — 5 fail kes berasingan (`case1.json` hingga `case5.json`). | Dilarang menggabungkan skrip cerita ke dalam kod enjin (`js/engine.js`). |
| **Keselamatan PWA** | Semua laluan aset dalam `sw.js`, `manifest.json`, `index.html`, dan kod JS mesti menggunakan laluan relatif (`./`). | Dilarang menggunakan laluan mutlak (`/assets/...`). |
| **Simpanan** | Auto-simpan kemajuan babak, bintang kredibiliti, bukti terkumpul, syiling, dan XP dalam `localStorage` (`jejak_hujan_1870_save_v1`). | Dilarang kehilangan kemajuan pemain apabila halaman dimuat semula. |

## 2. Katalog Rasmi (Single Source of Truth)
- `data/tiles.json`: 24 jubin jalan isometrik (`TL-01` hingga `TL-24`)
- `data/sprites.json`: Detektif Armand (8-penjuru, 11 bingkai) + 30 NPC (`NPC-01` hingga `NPC-30`)
- `data/props.json`: 100 prop bangunan, kenderaan, perabot, dekorasi & bukti (`P-01` hingga `P-100`)
- `data/case1.json` .. `data/case5.json`: Skrip penuh & peta 16×16 untuk 5 babak misteri 1870

## 3. Peta Fail Projek
```
jejak-hujan-1870/
├── .nojekyll
├── AI_RULES.md
├── README.md
├── index.html
├── manifest.json
├── sw.js
├── css/
│   └── noir-ui.css
├── js/
│   ├── main.js
│   ├── assets.js
│   ├── engine.js
│   ├── player.js
│   ├── dialogue.js
│   └── storage.js
├── data/
│   ├── tiles.json
│   ├── sprites.json
│   ├── props.json
│   ├── case1.json
│   ├── case2.json
│   ├── case3.json
│   ├── case4.json
│   └── case5.json
└── assets/
    ├── icons/ (icon-192.png, icon-512.png)
    ├── sprites/ (armand.png, npcs.png)
    ├── props/ (tileset.png, buildings.png, props_sheet.png, evidence.png)
    └── audio/ (rain_loop.wav, step_stone.wav, clue_chime.wav, ui_click.wav)
```
