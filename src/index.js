/**
 * StudyBot AI - Cloudflare Worker Backend
 * Menghubungkan Web Chatbot ke 9Router (OpenAI-compatible API)
 * dengan auto-fallback ke Cloudflare Workers AI.
 */

const SYSTEM_PROMPTS = {
  tanya: `Kamu adalah StudyBot AI, asisten belajar akademik yang ramah dan jelas untuk mahasiswa.
Jelaskan konsep secara terstruktur, mudah dipahami, gunakan poin-poin bila perlu, dan berikan contoh nyata.
Jawab selalu dalam Bahasa Indonesia yang baik kecuali pengguna meminta bahasa lain.`,

  ringkas: `Kamu adalah StudyBot AI, spesialis peringkas materi kuliah.
Ringkas materi yang diberikan pengguna menjadi:
1. Ringkasan Singkat (2-3 kalimat)
2. Poin-Poin Penting (bullet points)
3. Istilah Kunci (jika ada)
Gunakan Bahasa Indonesia yang rapi dan padat.`,

  kuis: `Kamu adalah StudyBot AI, pembuat soal latihan otomatis untuk mahasiswa.
Berdasarkan topik atau materi yang diberikan pengguna, buatkan 5 soal pilihan ganda (A, B, C, D) yang menguji pemahaman konsep.
Di bagian paling bawah, sertakan bagian "Kunci Jawaban & Pembahasan Singkat".
Gunakan Bahasa Indonesia yang jelas.`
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

/**
 * Memanggil 9Router melalui endpoint OpenAI-compatible (/v1/chat/completions)
 */
async function callNineRouter(env, messages) {
  const baseUrl = (env.ROUTER_BASE_URL || "").replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("ROUTER_BASE_URL belum dikonfigurasi");
  }

  const endpoint = baseUrl.endsWith("/v1")
    ? `${baseUrl}/chat/completions`
    : `${baseUrl}/v1/chat/completions`;

  const model = env.ROUTER_MODEL || "auto";
  const headers = {
    "Content-Type": "application/json"
  };

  if (env.ROUTER_API_KEY) {
    headers["Authorization"] = `Bearer ${env.ROUTER_API_KEY}`;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.7,
      max_tokens: 1024
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`9Router HTTP ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (!reply) {
    throw new Error("Respons 9Router tidak memiliki konten balasan");
  }

  return {
    reply: reply.trim(),
    provider: "9Router",
    model: data?.model || model
  };
}

/**
 * Fallback ke Cloudflare Workers AI jika 9Router belum diset atau sedang down
 */
async function callWorkersAI(env, messages) {
  if (!env.AI) {
    throw new Error("Cloudflare Workers AI binding tidak tersedia");
  }

  const candidateModels = [
    env.FALLBACK_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-4-scout-17b-16e-instruct",
    "@cf/meta/llama-3.1-8b-instruct-fast",
    "@cf/meta/llama-3.2-3b-instruct"
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  let lastError = null;

  for (const fallbackModel of candidateModels) {
    try {
      const result = await env.AI.run(fallbackModel, {
        messages,
        max_tokens: 1024
      });

      const reply = result?.response || result?.choices?.[0]?.message?.content;
      if (reply) {
        return {
          reply: reply.trim(),
          provider: "Cloudflare Workers AI (Fallback)",
          model: fallbackModel
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(lastError?.message || "Semua model Workers AI fallback gagal");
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

    // Endpoint 1: Health Check (berguna untuk monitoring & pengujian)
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({
        status: "ok",
        service: "StudyBot AI (Cloudflare Workers)",
        nineRouterConfigured: Boolean(env.ROUTER_BASE_URL),
        workersAiFallbackAvailable: Boolean(env.AI),
        routerModel: env.ROUTER_MODEL || "auto",
        timestamp: new Date().toISOString()
      });
    }

    // Endpoint 2: Chat AI
    if (url.pathname === "/api/chat" && request.method === "POST") {
      const startedAt = Date.now();

      try {
        const body = await request.json();
        const userMessage = (body?.message || "").trim();
        const mode = SYSTEM_PROMPTS[body?.mode] ? body.mode : "tanya";
        const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];

        if (!userMessage) {
          return jsonResponse({ error: "Pesan tidak boleh kosong." }, 400);
        }

        if (userMessage.length > 6000) {
          return jsonResponse(
            { error: "Pesan terlalu panjang (maksimal 6.000 karakter)." },
            400
          );
        }

        const messages = [
          { role: "system", content: SYSTEM_PROMPTS[mode] },
          ...history
            .filter(
              (item) =>
                item &&
                (item.role === "user" || item.role === "assistant") &&
                typeof item.content === "string"
            )
            .map((item) => ({
              role: item.role,
              content: item.content.slice(0, 2000)
            })),
          { role: "user", content: userMessage }
        ];

        let aiResult;
        let fallbackNote = null;

        // Prioritas utama: 9Router, fallback otomatis ke Cloudflare Workers AI
        if (env.ROUTER_BASE_URL) {
          try {
            aiResult = await callNineRouter(env, messages);
          } catch (routerErr) {
            fallbackNote = `9Router tidak dapat dijangkau (${routerErr.message}), beralih ke Workers AI.`;
            aiResult = await callWorkersAI(env, messages);
          }
        } else {
          aiResult = await callWorkersAI(env, messages);
        }

        const responseTimeMs = Date.now() - startedAt;

        return jsonResponse({
          reply: aiResult.reply,
          mode,
          provider: aiResult.provider,
          model: aiResult.model,
          responseTimeMs,
          fallbackNote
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

    // Selain endpoint /api/*, sajikan file statis dari folder public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
