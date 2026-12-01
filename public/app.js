const MODE_LABELS = {
  tanya: "Tanya Materi",
  ringkas: "Ringkas Materi",
  kuis: "Buat Kuis (5 Soal)"
};

let currentMode = "tanya";
let chatHistory = [];
let latencyRecords = [];

const chatContainer = document.getElementById("chatContainer");
const welcomeCard = document.getElementById("welcomeCard");
const chatForm = document.getElementById("chatForm");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const activeModeLabel = document.getElementById("activeModeLabel");
const avgLatencyLabel = document.getElementById("avgLatencyLabel");

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (res.ok && data.status === "ok") {
      statusPill.classList.add("online");
      statusText.textContent = data.nineRouterConfigured
        ? "Online • 9Router Aktif"
        : "Online • Workers AI";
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
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
}

function updateAverageLatency() {
  if (latencyRecords.length === 0) {
    avgLatencyLabel.textContent = "Rata-rata Response Time: -";
    return;
  }
  const sum = latencyRecords.reduce((a, b) => a + b, 0);
  const avg = Math.round(sum / latencyRecords.length);
  avgLatencyLabel.textContent = `Rata-rata Response Time (${latencyRecords.length}x uji): ${avg} ms`;
}

function appendMessage(role, text, meta = null) {
  if (welcomeCard) {
    welcomeCard.style.display = "none";
  }

  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;

  if (meta) {
    const metaDiv = document.createElement("div");
    metaDiv.className = "msg-meta";
    metaDiv.innerHTML = `
      <span class="badge">${meta.provider}</span>
      <span>Model: ${meta.model}</span>
      <span>Response Time: <strong>${meta.responseTimeMs} ms</strong></span>
    `;
    div.appendChild(metaDiv);
  }

  chatContainer.appendChild(div);
  chatContainer.scrollTop = chatContainer.scrollHeight;
  return div;
}

async function sendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed) return;

  appendMessage("user", trimmed);
  messageInput.value = "";
  sendBtn.disabled = true;

  const loadingEl = appendMessage("assistant", "Sedang memproses jawaban AI...");

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: trimmed,
        mode: currentMode,
        history: chatHistory
      })
    });

    const data = await res.json();
    loadingEl.remove();

    if (!res.ok) {
      appendMessage("error", `Error: ${data.error || "Terjadi kesalahan."} ${data.detail || ""}`);
      return;
    }

    appendMessage("assistant", data.reply, {
      provider: data.provider,
      model: data.model,
      responseTimeMs: data.responseTimeMs
    });

    chatHistory.push({ role: "user", content: trimmed });
    chatHistory.push({ role: "assistant", content: data.reply });
    if (chatHistory.length > 10) {
      chatHistory = chatHistory.slice(-10);
    }

    if (typeof data.responseTimeMs === "number") {
      latencyRecords.push(data.responseTimeMs);
      updateAverageLatency();
    }
  } catch (err) {
    loadingEl.remove();
    appendMessage("error", `Gagal terhubung ke server: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});

document.querySelectorAll(".sample-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    setMode(chip.dataset.mode);
    sendMessage(chip.dataset.prompt);
  });
});

clearBtn.addEventListener("click", () => {
  chatHistory = [];
  latencyRecords = [];
  updateAverageLatency();
  chatContainer.querySelectorAll(".msg").forEach((el) => el.remove());
  if (welcomeCard) {
    welcomeCard.style.display = "block";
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

checkHealth();
