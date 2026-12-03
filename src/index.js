/**
 * StudyBot AI v2.0 - Cloudflare Worker Backend
 * Platform Asisten Belajar Cerdas & Evaluasi Mandiri Berbasis Edge Cloud
 * Integrasi: 9Router (OpenAI-compatible Gateway) + Multi-Model Auto-Fallback Cloudflare Workers AI
 */

const ALLOWED_MODELS = [
  "auto",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/meta/llama-3.1-8b-instruct-fast",
  "@cf/meta/llama-3.2-3b-instruct"
];

const LEVEL_INSTRUCTIONS = {
  dasar: "Gunakan bahasa yang sangat sederhana, analogi sehari-hari, dan ramah untuk pemula.",
  mahasiswa: "Gunakan gaya akademik mahasiswa perguruan tinggi yang sistematis, jelas, disertai contoh konkret.",
  mendalam: "Gunakan analisis teknis mendalam setara jurnal/riset, bahas arsitektur, trade-off, dan detail konsep."
};

const SYSTEM_PROMPTS = {
  tanya: `Kamu adalah StudyBot AI v2, asisten akademik cerdas untuk mahasiswa.
Jelaskan materi secara terstruktur menggunakan subjudul singkat, poin-poin penting, dan contoh nyata.
Jawab selalu dalam Bahasa Indonesia yang baik kecuali diminta bahasa lain.`,

  ringkas: `Kamu adalah StudyBot AI v2, spesialis peringkas materi perkuliahan dan jurnal.
Susun hasil ringkasan dengan format Markdown berikut:
### Ringkasan Eksekutif
(2-3 kalimat inti materi)

### Poin-Poin Utama
- (poin penting terstruktur)

### Glosarium Istilah Kunci
- **Istilah**: Penjelasan singkat

### Kesimpulan Cepat
(1 kalimat pengingat utama)`,

  studi_kasus: `Kamu adalah StudyBot AI v2, analis studi kasus Sistem Informasi, Cloud Computing, dan Pemrograman.
Bedah kasus atau kode yang diberikan pengguna dengan struktur:
### 1. Identifikasi Masalah / Konteks
### 2. Analisis Teknis & Solusi Arsitektur
### 3. Kelebihan, Risiko, dan Rekomendasi Implementasi
Gunakan Bahasa Indonesia yang analitis dan aplikatif.`,

  kuis: `Kamu adalah StudyBot AI v2, pembuat kuis interaktif akademik.
Berdasarkan topik atau materi dari pengguna, buatkan TEPAT 5 soal pilihan ganda (4 opsi: A, B, C, D).
PENTING: Keluarkan HANYA JSON murni yang valid TANPA teks pembuka/penutup dan TANPA markdown code fence (\`\`\`json).
Format JSON wajib persis seperti ini:
{
  "title": "Judul Kuis Singkat",
  "questions": [
    {
      "question": "Pertanyaan nomor 1?",
      "options": [
        "A. Pilihan pertama",
        "B. Pilihan kedua",
        "C. Pilihan ketiga",
        "D. Pilihan keempat"
      ],
      "answerIndex": 0,
      "explanation": "Pembahasan singkat mengapa jawaban tersebut benar."
    }
  ]
}
Pastikan "options" selalu berisi 4 string dan "answerIndex" bernilai angka 0, 1, 2, atau 3 sesuai posisi jawaban yang benar.`,

  flashcard: `Kamu adalah StudyBot AI v2, pembuat kartu hafalan (flashcard) akademik.
Berdasarkan topik atau materi dari pengguna, buatkan TEPAT 6 flashcard konsep penting.
PENTING: Keluarkan HANYA JSON murni yang valid TANPA teks pembuka/penutup dan TANPA markdown code fence (\`\`\`json).
Format JSON wajib persis seperti ini:
{
  "topic": "Nama Topik Flashcard",
  "cards": [
    {
      "front": "Istilah atau Pertanyaan Singkat",
      "back": "Definisi atau Jawaban Padat dan Jelas (1-3 kalimat)"
    }
  ]
}`
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

function getEdgeInfo(request) {
  const cf = request.cf || {};
  return {
    colo: cf.colo || "EDGE",
    country: cf.country || "ID",
    httpProtocol: cf.httpProtocol || "HTTP/2",
    tlsVersion: cf.tlsVersion || "TLSv1.3"
  };
}

/**
 * Ekstraksi JSON aman jika model membungkus output dengan teks atau ```json
 */
function tryParseStructuredJson(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Memanggil 9Router melalui endpoint OpenAI-compatible (/v1/chat/completions)
 * Dilengkapi timeout 8 detik agar auto-fallback bekerja cepat bila 9Router down.
 */
async function callNineRouter(env, messages, requestedModel) {
  const baseUrl = (env.ROUTER_BASE_URL || "").replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("ROUTER_BASE_URL belum dikonfigurasi");
  }

  const endpoint = baseUrl.endsWith("/v1")
    ? `${baseUrl}/chat/completions`
    : `${baseUrl}/v1/chat/completions`;

  const model =
    requestedModel && requestedModel !== "auto"
      ? requestedModel
      : env.ROUTER_MODEL || "auto";

  const headers = {
    "Content-Type": "application/json"
  };

  if (env.ROUTER_API_KEY) {
    headers["Authorization"] = `Bearer ${env.ROUTER_API_KEY}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.5,
        max_tokens: 1400
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`9Router HTTP ${response.status}: ${errText.slice(0, 160)}`);
    }

    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content;
    if (!reply) {
      throw new Error("Respons 9Router kosong");
    }

    return {
      reply: reply.trim(),
      provider: "9Router Gateway",
      model: data?.model || model
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Memanggil Cloudflare Workers AI dengan dukungan pemilihan model spesifik & multi-model fallback
 */
async function callWorkersAI(env, messages, preferredModel, isFallback = false) {
  if (!env.AI) {
    throw new Error("Cloudflare Workers AI binding tidak tersedia");
  }

  const defaultPrimary = env.FALLBACK_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const firstChoice =
    preferredModel && preferredModel !== "auto" && ALLOWED_MODELS.includes(preferredModel)
      ? preferredModel
      : defaultPrimary;

  const candidateModels = [
    firstChoice,
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-4-scout-17b-16e-instruct",
    "@cf/meta/llama-3.1-8b-instruct-fast",
    "@cf/meta/llama-3.2-3b-instruct"
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  let lastError = null;

  for (const modelId of candidateModels) {
    try {
      const result = await env.AI.run(modelId, {
        messages,
        temperature: 0.4,
        max_tokens: 1400
      });

      const reply = result?.response || result?.choices?.[0]?.message?.content;
      if (reply) {
        const rawText = typeof reply === "string" ? reply : JSON.stringify(reply);
        return {
          reply: rawText.trim(),
          provider: isFallback ? "Cloudflare Workers AI (Auto-Fallback)" : "Cloudflare Workers AI (Direct)",
          model: modelId
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(lastError?.message || "Semua model Workers AI gagal merespons");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    // Endpoint 1: Health Check & Edge Info
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({
        status: "ok",
        version: "2.0.0",
        service: "StudyBot AI v2 (Cloudflare Workers)",
        nineRouterConfigured: Boolean(env.ROUTER_BASE_URL),
        workersAiFallbackAvailable: Boolean(env.AI),
        routerModel: env.ROUTER_MODEL || "auto",
        availableModels: ALLOWED_MODELS,
        edge: getEdgeInfo(request),
        timestamp: new Date().toISOString()
      });
    }

    // Endpoint 2: Chat, Quiz, Flashcard & Case Study AI
    if (url.pathname === "/api/chat" && request.method === "POST") {
      const startedAt = Date.now();
      const edge = getEdgeInfo(request);

      try {
        const body = await request.json();
        const userMessage = (body?.message || "").trim();
        const mode = SYSTEM_PROMPTS[body?.mode] ? body.mode : "tanya";
        const level = LEVEL_INSTRUCTIONS[body?.level] ? body.level : "mahasiswa";
        const preferredModel = ALLOWED_MODELS.includes(body?.preferredModel)
          ? body.preferredModel
          : "auto";
        const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];

        if (!userMessage) {
          return jsonResponse({ error: "Pesan tidak boleh kosong." }, 400);
        }

        if (userMessage.length > 8000) {
          return jsonResponse(
            { error: "Pesan terlalu panjang (maksimal 8.000 karakter)." },
            400
          );
        }

        const systemContent = `${SYSTEM_PROMPTS[mode]}\n\nTingkat kedalaman penjelasan: ${LEVEL_INSTRUCTIONS[level]}`;
        const isStructuredMode = mode === "kuis" || mode === "flashcard";

        const messages = [
          { role: "system", content: systemContent },
          ...(isStructuredMode
            ? []
            : history
                .filter(
                  (item) =>
                    item &&
                    (item.role === "user" || item.role === "assistant") &&
                    typeof item.content === "string"
                )
                .map((item) => ({
                  role: item.role,
                  content: item.content.slice(0, 2000)
                }))),
          { role: "user", content: userMessage }
        ];

        let aiResult;
        let fallbackNote = null;
        let failoverTriggered = false;

        // Jika pengguna memilih "auto" dan ROUTER_BASE_URL aktif -> coba 9Router dulu, lalu auto-fallback
        // Jika pengguna memilih model spesifik Workers AI -> langsung panggil model tersebut untuk perbandingan benchmark
        if (preferredModel === "auto" && env.ROUTER_BASE_URL) {
          try {
            aiResult = await callNineRouter(env, messages, preferredModel);
          } catch (routerErr) {
            failoverTriggered = true;
            fallbackNote = `9Router tidak terjangkau (${routerErr.message}), dialihkan otomatis ke Workers AI.`;
            aiResult = await callWorkersAI(env, messages, preferredModel, true);
          }
        } else {
          aiResult = await callWorkersAI(env, messages, preferredModel, false);
        }

        const responseTimeMs = Date.now() - startedAt;

        // Parsing data terstruktur bila mode kuis atau flashcard
        let structuredData = null;
        if (mode === "kuis") {
          const parsed = tryParseStructuredJson(aiResult.reply);
          if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
            structuredData = {
              type: "quiz",
              title: parsed.title || "Kuis Evaluasi Materi",
              questions: parsed.questions.slice(0, 5).map((q, idx) => ({
                question: String(q.question || `Pertanyaan ${idx + 1}`),
                options: Array.isArray(q.options) ? q.options.slice(0, 4).map(String) : [],
                answerIndex:
                  typeof q.answerIndex === "number" && q.answerIndex >= 0 && q.answerIndex <= 3
                    ? q.answerIndex
                    : 0,
                explanation: String(q.explanation || "")
              }))
            };
          }
        } else if (mode === "flashcard") {
          const parsed = tryParseStructuredJson(aiResult.reply);
          if (parsed && Array.isArray(parsed.cards) && parsed.cards.length > 0) {
            structuredData = {
              type: "flashcard",
              topic: parsed.topic || "Flashcard Konsep Penting",
              cards: parsed.cards.slice(0, 8).map((c) => ({
                front: String(c.front || "Konsep"),
                back: String(c.back || "Penjelasan")
              }))
            };
          }
        }

        const estimatedTokens = Math.max(
          1,
          Math.round((userMessage.length + aiResult.reply.length) / 4)
        );

        return jsonResponse({
          reply: aiResult.reply,
          structuredData,
          mode,
          level,
          provider: aiResult.provider,
          model: aiResult.model,
          responseTimeMs,
          estimatedTokens,
          failoverTriggered,
          fallbackNote,
          edge
        });
      } catch (err) {
        return jsonResponse(
          {
            error: "Gagal memproses permintaan AI.",
            detail: err.message
          },
          500
        );
      }
    }

    // Sajikan aset statis frontend dari direktori public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
