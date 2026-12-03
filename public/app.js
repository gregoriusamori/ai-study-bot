const MODE_LABELS = {
  tanya: "Tanya Materi",
  ringkas: "Ringkas Materi",
  kuis: "Kuis Interaktif (5 Soal)",
  flashcard: "Flashcard Hafalan",
  studi_kasus: "Bedah Studi Kasus"
};

const MODE_PLACEHOLDERS = {
  tanya: "Ketik pertanyaan konsep kuliah yang ingin dijelaskan...",
  ringkas: "Tempel paragraf catatan/artikel kuliah atau klik 📎 File untuk diringkas...",
  kuis: "Ketik topik kuliah untuk dibuatkan 5 soal kuis pilihan ganda interaktif...",
  flashcard: "Ketik topik atau materi untuk dibuatkan 6 kartu hafalan (flashcard)...",
  studi_kasus: "Tempel deskripsi studi kasus sistem informasi, arsitektur cloud, atau potongan kode..."
};

const STORAGE_KEY_LOGS = "studybot_v2_telemetry";

let currentMode = "tanya";
let chatHistory = [];
let sessionNotes = [];
let telemetryLogs = loadTelemetryLogs();

const chatContainer = document.getElementById("chatContainer");
const welcomeCard = document.getElementById("welcomeCard");
const chatForm = document.getElementById("chatForm");
const messageInput = document.getElementById("messageInput");
const fileInput = document.getElementById("fileInput");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const activeModeLabel = document.getElementById("activeModeLabel");
const edgeNodeLabel = document.getElementById("edgeNodeLabel");
const avgLatencyLabel = document.getElementById("avgLatencyLabel");
const levelSelect = document.getElementById("levelSelect");
const modelSelect = document.getElementById("modelSelect");

// Telemetry Modal Elements
const telemetryBtn = document.getElementById("telemetryBtn");
const telemetryModal = document.getElementById("telemetryModal");
const closeModalBtn = document.getElementById("closeModalBtn");
const reqCountBadge = document.getElementById("reqCountBadge");
const telemetryBody = document.getElementById("telemetryBody");
const statTotal = document.getElementById("statTotal");
const statAvg = document.getElementById("statAvg");
const statMinMax = document.getElementById("statMinMax");
const statFailover = document.getElementById("statFailover");
const runBenchmarkBtn = document.getElementById("runBenchmarkBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const clearTelemetryBtn = document.getElementById("clearTelemetryBtn");
const exportMdBtn = document.getElementById("exportMdBtn");

function loadTelemetryLogs() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_LOGS);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

function saveTelemetryLogs() {
  try {
    localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(telemetryLogs.slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Lightweight & safe Markdown-to-HTML renderer
 */
function renderMarkdown(raw) {
  const escaped = escapeHtml(raw);
  const codeBlocks = [];

  let text = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${code.trim()}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  const lines = text.split("\n");
  const out = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(trimmed);
      continue;
    }

    if (/^#{1,3}\s+/.test(trimmed)) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      const heading = trimmed.replace(/^#{1,3}\s+/, "");
      out.push(`<h3>${formatInline(heading)}</h3>`);
    } else if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      const item = trimmed.replace(/^([-*]|\d+\.)\s+/, "");
      out.push(`<li>${formatInline(item)}</li>`);
    } else if (trimmed === "") {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<p>${formatInline(trimmed)}</p>`);
    }
  }

  if (inList) out.push("</ul>");

  let html = out.join("");
  codeBlocks.forEach((block, idx) => {
    html = html.replace(`@@CODEBLOCK_${idx}@@`, block);
  });
  return html;
}

function formatInline(str) {
  return str
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (res.ok && data.status === "ok") {
      statusPill.classList.add("online");
      const colo = data.edge?.colo || "EDGE";
      edgeNodeLabel.textContent = `${colo} (${data.edge?.tlsVersion || "TLSv1.3"})`;
      statusText.textContent = data.nineRouterConfigured
        ? `Online • Edge ${colo} • 9Router+Fallback`
        : `Online • Edge ${colo} • Workers AI`;
    } else {
      throw new Error("Health check gagal");
    }
  } catch {
    statusPill.classList.add("error");
    statusText.textContent = "Backend tidak terjangkau";
  }
}

function setMode(mode) {
  currentMode = mode;
  activeModeLabel.textContent = MODE_LABELS[mode] || mode;
  messageInput.placeholder = MODE_PLACEHOLDERS[mode] || MODE_PLACEHOLDERS.tanya;
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
}

function updateTelemetryUI() {
  reqCountBadge.textContent = String(telemetryLogs.length);
  statTotal.textContent = String(telemetryLogs.length);

  if (telemetryLogs.length === 0) {
    avgLatencyLabel.textContent = "Rata-rata Response Time: -";
    statAvg.textContent = "-";
    statMinMax.textContent = "-";
    statFailover.textContent = "0x";
    telemetryBody.innerHTML =
      '<tr><td colspan="7" class="empty-row">Belum ada data pengujian. Kirim pesan atau klik "Jalankan Uji Otomatis".</td></tr>';
    return;
  }

  const latencies = telemetryLogs.map((r) => r.responseTimeMs);
  const sum = latencies.reduce((a, b) => a + b, 0);
  const avg = Math.round(sum / latencies.length);
  const min = Math.min(...latencies);
  const max = Math.max(...latencies);
  const failovers = telemetryLogs.filter((r) => r.failoverTriggered).length;

  avgLatencyLabel.textContent = `Rata-rata (${latencies.length}x uji): ${avg} ms`;
  statAvg.textContent = `${avg} ms`;
  statMinMax.textContent = `${min} / ${max} ms`;
  statFailover.textContent = `${failovers}x`;

  telemetryBody.innerHTML = telemetryLogs
    .map(
      (log, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(log.time)}</td>
        <td>${escapeHtml(MODE_LABELS[log.mode] || log.mode)}</td>
        <td>${escapeHtml(log.provider)}<br/><small>${escapeHtml(log.model)}</small></td>
        <td>${escapeHtml(log.colo)}</td>
        <td>~${log.estimatedTokens}</td>
        <td><strong>${log.responseTimeMs} ms</strong></td>
      </tr>
    `
    )
    .join("");
}

function buildQuizElement(quizData) {
  const wrapper = document.createElement("div");
  wrapper.className = "quiz-box";

  const total = quizData.questions.length;
  let answeredCount = 0;
  let correctCount = 0;

  const header = document.createElement("div");
  header.className = "quiz-header";
  header.innerHTML = `
    <strong>🎯 ${escapeHtml(quizData.title)}</strong>
    <span class="quiz-score">Skor: 0/${total} (Nilai: 0)</span>
  `;
  const scoreEl = header.querySelector(".quiz-score");
  wrapper.appendChild(header);

  quizData.questions.forEach((q, qIdx) => {
    const item = document.createElement("div");
    item.className = "quiz-item";

    const qTitle = document.createElement("div");
    qTitle.className = "quiz-q";
    qTitle.textContent = `${qIdx + 1}. ${q.question}`;
    item.appendChild(qTitle);

    const optsWrap = document.createElement("div");
    optsWrap.className = "quiz-opts";

    const expDiv = document.createElement("div");
    expDiv.className = "quiz-exp";
    expDiv.innerHTML = `<strong>Pembahasan:</strong> ${escapeHtml(q.explanation || "Jawaban benar telah ditandai hijau.")}`;

    q.options.forEach((optText, optIdx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quiz-opt-btn";
      btn.textContent = optText;

      btn.addEventListener("click", () => {
        const allBtns = optsWrap.querySelectorAll(".quiz-opt-btn");
        allBtns.forEach((b) => (b.disabled = true));

        answeredCount++;
        if (optIdx === q.answerIndex) {
          correctCount++;
          btn.classList.add("correct");
        } else {
          btn.classList.add("wrong");
          if (allBtns[q.answerIndex]) {
            allBtns[q.answerIndex].classList.add("correct");
          }
        }

        expDiv.classList.add("visible");
        const nilai = Math.round((correctCount / total) * 100);
        scoreEl.textContent = `Skor: ${correctCount}/${total} • Terjawab: ${answeredCount}/${total} (Nilai: ${nilai})`;
      });

      optsWrap.appendChild(btn);
    });

    item.appendChild(optsWrap);
    item.appendChild(expDiv);
    wrapper.appendChild(item);
  });

  return wrapper;
}

function buildFlashcardElement(fcData) {
  const wrapper = document.createElement("div");
  const title = document.createElement("h3");
  title.style.color = "#38bdf8";
  title.style.marginBottom = "6px";
  title.textContent = `🃏 ${fcData.topic} (Klik kartu untuk membalik)`;
  wrapper.appendChild(title);

  const grid = document.createElement("div");
  grid.className = "flashcard-grid";

  fcData.cards.forEach((card, idx) => {
    const cardEl = document.createElement("div");
    cardEl.className = "flashcard";
    let flipped = false;

    const renderFace = () => {
      cardEl.classList.toggle("flipped", flipped);
      cardEl.innerHTML = `
        <span class="fc-tag">${flipped ? "Jawaban / Definisi" : `Kartu #${idx + 1} • Konsep`}</span>
        <div class="fc-content">${escapeHtml(flipped ? card.back : card.front)}</div>
        <span class="fc-hint">${flipped ? "↩ Klik untuk kembali ke pertanyaan" : "👆 Klik untuk lihat jawaban"}</span>
      `;
    };

    cardEl.addEventListener("click", () => {
      flipped = !flipped;
      renderFace();
    });

    renderFace();
    grid.appendChild(cardEl);
  });

  wrapper.appendChild(grid);
  return wrapper;
}

function appendMessage(role, text, meta = null, structuredData = null) {
  if (welcomeCard) {
    welcomeCard.style.display = "none";
  }

  const div = document.createElement("div");
  div.className = `msg ${role}`;

  if (role === "assistant" && structuredData?.type === "quiz") {
    div.appendChild(buildQuizElement(structuredData));
  } else if (role === "assistant" && structuredData?.type === "flashcard") {
    div.appendChild(buildFlashcardElement(structuredData));
  } else if (role === "assistant") {
    const mdDiv = document.createElement("div");
    mdDiv.className = "md-body";
    mdDiv.innerHTML = renderMarkdown(text);
    div.appendChild(mdDiv);
  } else {
    div.textContent = text;
  }

  if (meta) {
    const metaDiv = document.createElement("div");
    metaDiv.className = "msg-meta";
    metaDiv.innerHTML = `
      <span class="badge">${escapeHtml(meta.provider)}</span>
      <span>Model: ${escapeHtml(meta.model.replace("@cf/meta/", ""))}</span>
      <span>Edge: ${escapeHtml(meta.colo || "EDGE")}</span>
      <span>~${meta.estimatedTokens || 0} tok</span>
      <span>Latency: <strong>${meta.responseTimeMs} ms</strong></span>
      <button type="button" class="copy-mini-btn">Salin</button>
    `;

    const copyBtn = metaDiv.querySelector(".copy-mini-btn");
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Tersalin ✓";
        setTimeout(() => (copyBtn.textContent = "Salin"), 1500);
      } catch {
        copyBtn.textContent = "Gagal";
      }
    });

    div.appendChild(metaDiv);
  }

  chatContainer.appendChild(div);
  chatContainer.scrollTop = chatContainer.scrollHeight;
  return div;
}

async function sendMessage(text, overrideMode = null) {
  const trimmed = text.trim();
  if (!trimmed) return;

  const activeMode = overrideMode || currentMode;
  if (overrideMode) setMode(overrideMode);

  appendMessage("user", trimmed);
  messageInput.value = "";
  sendBtn.disabled = true;

  const loadingEl = appendMessage("assistant", "⏳ Sedang memproses di Cloudflare Edge AI...");

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: trimmed,
        mode: activeMode,
        level: levelSelect.value,
        preferredModel: modelSelect.value,
        history: chatHistory
      })
    });

    const data = await res.json();
    loadingEl.remove();

    if (!res.ok) {
      appendMessage("error", `Error: ${data.error || "Terjadi kesalahan."} ${data.detail || ""}`);
      return;
    }

    const colo = data.edge?.colo || "EDGE";
    edgeNodeLabel.textContent = `${colo} (${data.edge?.tlsVersion || "TLSv1.3"})`;

    appendMessage(
      "assistant",
      data.reply,
      {
        provider: data.provider,
        model: data.model,
        colo,
        estimatedTokens: data.estimatedTokens,
        responseTimeMs: data.responseTimeMs
      },
      data.structuredData
    );

    sessionNotes.push({
      mode: MODE_LABELS[activeMode] || activeMode,
      prompt: trimmed,
      reply: data.reply,
      model: data.model,
      latency: data.responseTimeMs
    });

    if (activeMode !== "kuis" && activeMode !== "flashcard") {
      chatHistory.push({ role: "user", content: trimmed });
      chatHistory.push({ role: "assistant", content: data.reply });
      if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);
    }

    if (typeof data.responseTimeMs === "number") {
      telemetryLogs.push({
        time: new Date().toLocaleTimeString("id-ID"),
        mode: activeMode,
        provider: data.provider,
        model: data.model,
        colo,
        estimatedTokens: data.estimatedTokens || 0,
        responseTimeMs: data.responseTimeMs,
        failoverTriggered: Boolean(data.failoverTriggered)
      });
      saveTelemetryLogs();
      updateTelemetryUI();
    }
  } catch (err) {
    loadingEl.remove();
    appendMessage("error", `Gagal terhubung ke server: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

// Event Listeners
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});

document.querySelectorAll(".sample-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    sendMessage(chip.dataset.prompt, chip.dataset.mode);
  });
});

fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 50000) {
    alert("Ukuran file maksimal 50 KB untuk diimpor ke kotak pesan.");
    fileInput.value = "";
    return;
  }
  const content = await file.text();
  messageInput.value = `[Materi dari file ${file.name}]:\n${content.slice(0, 7500)}`;
  fileInput.value = "";
  messageInput.focus();
});

clearBtn.addEventListener("click", () => {
  chatHistory = [];
  sessionNotes = [];
  chatContainer.querySelectorAll(".msg").forEach((el) => el.remove());
  if (welcomeCard) welcomeCard.style.display = "block";
});

exportMdBtn.addEventListener("click", () => {
  if (sessionNotes.length === 0) {
    alert("Belum ada percakapan untuk diunduh.");
    return;
  }
  const lines = [
    "# Catatan Belajar — StudyBot AI v2.0",
    `Tanggal Ekspor: ${new Date().toLocaleString("id-ID")}`,
    ""
  ];
  sessionNotes.forEach((n, idx) => {
    lines.push(`## ${idx + 1}. [${n.mode}]`);
    lines.push(`**Pertanyaan / Input:**\n${n.prompt}\n`);
    lines.push(`**Hasil AI (${n.model} • ${n.latency} ms):**\n${n.reply}\n`);
    lines.push("---\n");
  });

  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Catatan-StudyBot-${Date.now()}.md`;
  a.click();
});

telemetryBtn.addEventListener("click", () => {
  updateTelemetryUI();
  telemetryModal.classList.remove("hidden");
});

closeModalBtn.addEventListener("click", () => {
  telemetryModal.classList.add("hidden");
});

telemetryModal.addEventListener("click", (e) => {
  if (e.target === telemetryModal) telemetryModal.classList.add("hidden");
});

clearTelemetryBtn.addEventListener("click", () => {
  telemetryLogs = [];
  saveTelemetryLogs();
  updateTelemetryUI();
});

exportCsvBtn.addEventListener("click", () => {
  if (telemetryLogs.length === 0) {
    alert("Belum ada data telemetri untuk diekspor.");
    return;
  }
  const header = "No,Waktu,Mode,Provider,Model,Edge_PoP,Estimasi_Token,Failover,Response_Time_ms";
  const rows = telemetryLogs.map(
    (r, i) =>
      `${i + 1},"${r.time}","${MODE_LABELS[r.mode] || r.mode}","${r.provider}","${r.model}","${r.colo}",${r.estimatedTokens},${r.failoverTriggered},${r.responseTimeMs}`
  );
  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Benchmark-StudyBot-Cloud-${Date.now()}.csv`;
  a.click();
});

runBenchmarkBtn.addEventListener("click", async () => {
  runBenchmarkBtn.disabled = true;
  const origText = runBenchmarkBtn.textContent;
  const suite = [
    { mode: "tanya", prompt: "Jelaskan secara ringkas konsep Serverless Edge Computing." },
    { mode: "ringkas", prompt: "Cloud computing menyediakan sumber daya komputasi elastis berbasis jaringan dengan model IaaS, PaaS, dan SaaS serta pembayaran sesuai pemakaian." },
    { mode: "kuis", prompt: "Dasar Cloud Computing dan Keamanan API." }
  ];

  try {
    for (let i = 0; i < suite.length; i++) {
      runBenchmarkBtn.textContent = `⏳ Menguji (${i + 1}/${suite.length})...`;
      await sendMessage(suite[i].prompt, suite[i].mode);
    }
  } finally {
    runBenchmarkBtn.disabled = false;
    runBenchmarkBtn.textContent = origText;
  }
});

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendMessage(messageInput.value);
});

messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

updateTelemetryUI();
checkHealth();
