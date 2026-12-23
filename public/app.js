const statusEl = document.querySelector("#status");
const resultEl = document.querySelector("#result");
const generateBtn = document.querySelector("#generate");
const mediaInput = document.querySelector("#media");
let mode = "text";
const chatHistory = [];

function addChatMessage(role, text) {
  const list = document.querySelector("#chatMessages");
  const item = document.createElement("div");
  item.className = `chat-message ${role === "user" ? "from-user" : "from-ai"}`;
  const label = document.createElement("strong");
  label.textContent = role === "user" ? "أنت" : "HAKIM AI";
  const body = document.createElement("p");
  body.textContent = text;
  item.append(label, body);
  list.appendChild(item);
  list.scrollTop = list.scrollHeight;
}

async function checkStatus() {
  try {
    const response = await fetch("/api/status");
    const data = await response.json();
    const chat = data.chatConnected ? "Gemini متصل" : "Gemini غير مربوط";
    const video = data.videoConnected ? "الفيديو متصل" : "الفيديو غير مربوط";
    statusEl.textContent = `${chat} · ${video}`;
    statusEl.dataset.connected = data.chatConnected ? "true" : "false";
  } catch {
    statusEl.textContent = "الخادم غير متاح";
  }
}

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("active"));
    button.classList.add("active");
    mode = button.dataset.mode;
    const title = document.querySelector("#uploadTitle");
    const hint = document.querySelector("#uploadHint");
    const labels = {
      text: ["أضف صورة أو فيديو مرجعياً", "محرك الفيديو النصي يحتاج إلى إعداد ComfyUI"],
      image: ["اختر صورة لتحريكها", "هذه الميزة لم تُربط بمحرك الصور بعد"],
      continue: ["اختر فيديو تريد إكماله", "هذه الميزة لم تُربط بمحرك إكمال الفيديو بعد"]
    };
    title.textContent = labels[mode][0];
    hint.textContent = labels[mode][1];
    mediaInput.accept = mode === "image" ? "image/*" : mode === "continue" ? "video/*" : "image/*,video/*";
    resultEl.textContent = mode === "text"
      ? "اكتب وصف المشهد. يتطلب إنشاء الفيديو محرك ComfyUI متصلًا."
      : labels[mode][1];
  });
});

mediaInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (file) document.querySelector("#uploadTitle").textContent = file.name;
});

generateBtn.addEventListener("click", async () => {
  const description = document.querySelector("#prompt").value.trim();
  if (!description) {
    resultEl.textContent = "اكتب وصف المشهد أولاً.";
    return;
  }
  if (mode !== "text") {
    resultEl.textContent = "هذه الميزة غير مربوطة بعد. المتاح الآن هو مسار النص إلى فيديو عند إعداد ComfyUI.";
    return;
  }
  if (mediaInput.files.length) {
    resultEl.textContent = "أزل الملف المرجعي حاليًا؛ رفع الصور والفيديو لم يُربط بالـ workflow بعد.";
    return;
  }

  const promptNode = window.prompt("أدخل رقم عقدة النص في ComfyUI workflow:");
  if (!promptNode) return;
  const promptInput = window.prompt("أدخل اسم مدخل النص في العقدة (غالبًا text):", "text");
  if (!promptInput) return;

  generateBtn.disabled = true;
  generateBtn.textContent = "جارٍ إرسال المهمة...";
  const form = new FormData();
  form.append("prompt", description);
  form.append("mode", mode);
  form.append("promptNode", promptNode.trim());
  form.append("promptInput", promptInput.trim());
  form.append("ratio", document.querySelector("#ratio").value);
  form.append("duration", document.querySelector("#duration").value);

  try {
    const response = await fetch("/api/generate", { method: "POST", body: form });
    const data = await response.json();
    resultEl.textContent = response.ok
      ? `${data.message} رقم المهمة: ${data.prompt_id}`
      : (data.error || "تعذر إنشاء الفيديو.");
  } catch {
    resultEl.textContent = "تعذر الاتصال بالخادم.";
  } finally {
    generateBtn.disabled = false;
    generateBtn.textContent = "✦ إنشاء الفيديو";
  }
});

document.querySelector("#chatForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#chatInput");
  const sendButton = document.querySelector("#chatSend");
  const message = input.value.trim();
  if (!message) return;

  chatHistory.push({ role: "user", text: message });
  addChatMessage("user", message);
  input.value = "";
  input.disabled = true;
  sendButton.disabled = true;
  sendButton.textContent = "جارٍ الرد...";

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chatHistory.slice(-12) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "حدث خطأ أثناء الاتصال بـ Gemini.");
    chatHistory.push({ role: "model", text: data.answer });
    addChatMessage("model", data.answer);
  } catch (error) {
    addChatMessage("model", `تعذر إكمال الطلب: ${error.message}`);
    // Remove the failed user turn from API history to avoid sending an unanswered turn next time.
    chatHistory.pop();
  } finally {
    input.disabled = false;
    sendButton.disabled = false;
    sendButton.textContent = "إرسال";
    input.focus();
  }
});

checkStatus();
