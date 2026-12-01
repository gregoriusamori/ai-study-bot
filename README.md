# StudyBot AI — Asisten Belajar & Pembuat Kuis Otomatis

Aplikasi Web Chatbot AI berbasis Cloud Computing yang berjalan di **Cloudflare Workers** dan terhubung ke **9Router** (OpenAI-compatible AI API Router) dengan **auto-fallback ke Cloudflare Workers AI**.

Dibuat untuk Tugas Besar Mata Kuliah **Cloud Computing (UNISM.SI011)** — Program Studi Sistem Informasi, Universitas Sari Mulia.

## Fitur Utama
1. **Tanya Materi**: Menjawab pertanyaan konsep perkuliahan secara terstruktur.
2. **Ringkas Materi**: Meringkas catatan/artikel kuliah menjadi ringkasan singkat, poin penting, dan istilah kunci.
3. **Buat Kuis (5 Soal)**: Menghasilkan 5 soal pilihan ganda beserta kunci jawaban & pembahasan otomatis.
4. **Auto-Fallback Cloud**: Menggunakan **9Router** sebagai router AI utama dan otomatis beralih ke **Cloudflare Workers AI** bila 9Router sedang tidak terjangkau.
5. **Pengukur Response Time**: Menampilkan waktu respons (`ms`) pada tiap balasan serta rata-rata latensi secara real-time untuk mendukung pengujian sistem.

## Arsitektur Cloud

```text
User (Browser)
   │  HTTPS
   ▼
Cloudflare Edge Network (Workers + Static Assets)
   ├── GET /              → UI Web Chatbot (public/)
   ├── GET /api/health    → Monitoring & Health Check
   └── POST /api/chat     → Worker Backend (src/index.js)
          │
          ├── [Utama]    → 9Router (OpenAI-compatible /v1/chat/completions) → LLM Provider
          └── [Fallback] → Cloudflare Workers AI (@cf/meta/llama-3.1-8b-instruct)
```

## Struktur Proyek

```text
ai-study-bot/
├── public/
│   ├── index.html       # Antarmuka Web Chatbot
│   ├── style.css        # Styling responsif
│   └── app.js           # Logika chat, mode belajar, dan kalkulasi response time
├── src/
│   └── index.js         # Backend Cloudflare Worker (/api/chat & /api/health)
├── wrangler.jsonc       # Konfigurasi Cloudflare Workers & Workers AI binding
├── package.json         # Metadata proyek & script Wrangler
├── .env.example         # Contoh variabel environment (tanpa kredensial asli)
└── .gitignore           # Melindungi file rahasia agar tidak ikut ter-push ke GitHub
```

## Cara Deploy ke Cloudflare Workers (Tanpa Perlu Install Node.js di Laptop)

### 1. Upload ke GitHub
```bash
cd ai-study-bot
git init
git add .
git commit -m "Initial commit: StudyBot AI Cloudflare Workers + 9Router"
git branch -M main
git remote add origin https://github.com/<username-kamu>/ai-study-bot.git
git push -u origin main
```

### 2. Deploy lewat Cloudflare Dashboard
1. Login ke [dash.cloudflare.com](https://dash.cloudflare.com).
2. Buka menu **Workers & Pages** → klik **Create** → pilih tab **Workers** → **Import a repository**.
3. Hubungkan akun GitHub dan pilih repository `ai-study-bot`.
4. Biarkan pengaturan default (Cloudflare otomatis membaca `wrangler.jsonc`), lalu klik **Deploy**.
5. Setelah selesai, aplikasi langsung online di URL `https://ai-study-bot.<subdomain-kamu>.workers.dev`.

### 3. Menghubungkan ke 9Router (Opsional / Utama)
1. Jalankan 9Router di cloud VM/container (misalnya Railway, Render, atau VPS Docker):
   ```bash
   docker run -d --name 9router -p 20128:20128 \
     -v "$HOME/.9router:/app/data" -e DATA_DIR=/app/data \
     decolua/9router:latest
   ```
   *(Atau ekspos dengan HTTPS menggunakan Cloudflare Tunnel)*.
2. Di Cloudflare Dashboard → buka Worker `ai-study-bot` → **Settings** → **Variables and Secrets** → tambahkan:
   - `ROUTER_BASE_URL` (Plaintext): URL HTTPS endpoint 9Router kamu (contoh: `https://9router.domainkamu.com`)
   - `ROUTER_API_KEY` (**Secret**): API Key 9Router kamu
   - `ROUTER_MODEL` (Plaintext): nama model atau `auto`
3. Klik **Deploy** ulang. Jika `ROUTER_BASE_URL` belum diisi, bot tetap berjalan normal menggunakan **Cloudflare Workers AI**.

## Keamanan
- Tidak ada API key, password, atau token yang ditulis langsung (*hardcoded*) di dalam source code.
- Seluruh kredensial disimpan menggunakan **Cloudflare Secrets / Environment Variables**.
- Seluruh komunikasi pengguna menggunakan **HTTPS** otomatis dari Cloudflare Edge.

## Penulis
- **Nama**: Gregorius Amori
- **NIM**: (Isi NIM Kamu)
- **Program Studi**: Sistem Informasi — Universitas Sari Mulia
