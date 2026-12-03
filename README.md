# StudyBot AI v2.0 — Platform Belajar Cerdas & Evaluasi Mandiri Berbasis Edge Cloud

Aplikasi Web AI pembelajaran interaktif berbasis *Serverless Edge Computing* yang berjalan di **Cloudflare Workers**, terintegrasi dengan **9Router** (*OpenAI-compatible AI API Gateway*) dan mekanisme **Multi-Model Auto-Fallback Cloudflare Workers AI**.

- **URL Aplikasi Aktif (Cloud):** https://ai-study-bott.gregorius-amori.workers.dev
- **Mata Kuliah:** Cloud Computing (`UNISM.SI011`) — Program Studi Sistem Informasi, Universitas Sari Mulia

---

## Fitur Utama (v2.0)
1. **5 Mode Pembelajaran Akademik:**
   - **💬 Tanya Materi:** Penjelasan konsep terstruktur dengan format Markdown rapi.
   - **📝 Ringkas Materi:** Ringkasan eksekutif, poin utama, glosarium istilah kunci, dan kesimpulan cepat.
   - **🎯 Kuis Interaktif (Klik & Skor Otomatis):** Menghasilkan 5 soal pilihan ganda interaktif dengan pengecekan jawaban instan (hijau/merah), skor nilai (0–100), dan pembahasan per soal.
   - **🃏 Flashcard Hafalan (Flip Card):** Menghasilkan 6 kartu konsep bolak-balik untuk menghafal definisi penting.
   - **🔍 Bedah Studi Kasus / Kode:** Analisis masalah sistem informasi, solusi arsitektur cloud, dan evaluasi risiko.
2. **Pemilih Kedalaman & Multi-Model Cloud:**
   - Pilihan tingkat kedalaman (*Dasar*, *Mahasiswa*, *Mendalam/Riset*).
   - Pilihan routing model cloud (`Auto: 9Router → Fallback`, `Llama 3.3 70B FP8 Fast`, `Llama 4 Scout 17B MoE`, `Llama 3.1 8B Fast`) untuk eksperimen perbandingan performa model.
3. **Impor File Materi & Ekspor Catatan Belajar:**
   - Unggah file materi (`.txt`, `.md`, kode sumber) langsung ke kotak input dan unduh hasil sesi belajar sebagai file `.md`.
4. **Panel Cloud Telemetry & Benchmark Otomatis:**
   - Mencatat lokasi *Edge Data Center* Cloudflare (`colo`, misal `SIN`/`CGK`), protokol TLS, estimasi token, status *failover*, serta *Response Time (`ms`)*.
   - Dilengkapi tombol **Uji Otomatis (3 Mode)** dan **Ekspor Tabel Pengujian (`.CSV`)** untuk mendukung analisis ilmiah jurnal.

---

## Arsitektur Cloud

```text
User (Browser Desktop / Mobile)
   │  HTTPS (TLS 1.3 Anycast)
   ▼
Cloudflare Global Edge Network (Workers + Static Assets)
   ├── GET /              → Interactive Web App v2.0 (public/)
   ├── GET /api/health    → Health Check + Edge PoP Info (colo, TLS)
   └── POST /api/chat     → AI Orchestrator & JSON Parser (src/index.js)
          │
          ├── [Prioritas Utama: 8s Timeout] → 9Router (/v1/chat/completions)
          └── [Multi-Model Auto-Fallback]   → Cloudflare Workers AI
                 ├── @cf/meta/llama-3.3-70b-instruct-fp8-fast
                 ├── @cf/meta/llama-4-scout-17b-16e-instruct
                 └── @cf/meta/llama-3.1-8b-instruct-fast
```

---

## Struktur Proyek

```text
ai-study-bot/
├── public/
│   ├── index.html       # Antarmuka Web v2.0 & Modal Cloud Telemetry
│   ├── style.css        # Desain responsif, kuis interaktif, & flashcard
│   └── app.js           # Markdown renderer, kuis/flashcard interaktif, & CSV benchmark
├── src/
│   └── index.js         # Backend Cloudflare Worker v2.0 + Multi-Model Fallback
├── wrangler.jsonc       # Konfigurasi Cloudflare Workers & Workers AI binding
├── package.json         # Metadata proyek & script deploy Wrangler
├── .env.example         # Contoh variabel environment (tanpa kredensial asli)
└── .gitignore           # Melindungi file rahasia agar tidak ter-push ke GitHub
```

---

## Keamanan
- Tidak ada kredensial, password, atau API key yang ditulis langsung (*hardcoded*) di dalam kode sumber.
- Token rahasia (`ROUTER_API_KEY`) disimpan menggunakan fitur terenkripsi **Cloudflare Secrets**.
- Dilengkapi pembatasan metode HTTP, batas ukuran pesan (8.000 karakter), *AbortController timeout* (8 detik) pada gateway eksternal, dan sanitasi HTML (*XSS escaping*) pada sisi klien.

## Penulis
- **Nama:** Gregorius Amori
- **Program Studi:** Sistem Informasi — Universitas Sari Mulia
