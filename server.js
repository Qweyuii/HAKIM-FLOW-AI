const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const COMFY_URL = (process.env.COMFY_URL || "").replace(/\/$/, "");
const COMFY_WORKFLOW = process.env.COMFY_WORKFLOW || "";
const CLIENT_ID = crypto.randomUUID();

const uploadsDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  dest: uploadsDir,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/");
    cb(allowed ? null : new Error("نوع الملف غير مدعوم."), allowed);
  }
});

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const chatRequests = new Map();
function chatRateLimit(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const entry = chatRequests.get(key);
  if (!entry || now - entry.startedAt > 60_000) {
    chatRequests.set(key, { startedAt: now, count: 1 });
    return next();
  }
  if (entry.count >= 12) {
    return res.status(429).json({ error: "وصلت إلى حد الرسائل المؤقت. انتظر دقيقة ثم حاول مجددًا." });
  }
  entry.count += 1;
  next();
}
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of chatRequests) {
    if (now - value.startedAt > 120_000) chatRequests.delete(key);
  }
}, 120_000).unref();

app.get("/api/status", (_req, res) => {
  res.json({
    app: "HAKIM FLOW AI",
    chatConnected: Boolean(GEMINI_API_KEY),
    videoConnected: Boolean(COMFY_URL && COMFY_WORKFLOW),
    provider: "Google Gemini + optional ComfyUI",
    model: GEMINI_MODEL
  });
});

app.post("/api/chat", chatRateLimit, async (req, res) => {
  if (!GEMINI_API_KEY) {
    return res.status(503).json({ error: "مفتاح Gemini غير موجود في إعدادات Render. أضف GEMINI_API_KEY." });
  }

  const incoming = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = incoming.slice(-12).filter((item) =>
    item &&
    (item.role === "user" || item.role === "model") &&
    typeof item.text === "string" &&
    item.text.trim().length > 0
  );

  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return res.status(400).json({ error: "اكتب رسالة أولاً." });
  }
  if (messages.some((item) => item.text.length > 6000)) {
    return res.status(413).json({ error: "الرسالة طويلة جدًا. اختصرها ثم حاول مجددًا." });
  }

  const contents = messages.map((item) => ({
    role: item.role,
    parts: [{ text: item.text.trim() }]
  }));

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: "أنت مساعد HAKIM FLOW AI. أجب باللغة التي يستخدمها الشخص، وكن واضحًا ومفيدًا. إذا لم تعرف معلومة فقل ذلك ولا تخترعها." }]
          },
          contents,
          generationConfig: { temperature: 0.7, maxOutputTokens: 1200 }
        }),
        signal: AbortSignal.timeout(60_000)
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = data?.error?.message || "تعذر على Gemini معالجة الطلب.";
      return res.status(response.status === 429 ? 429 : 502).json({
        error: `خطأ من Gemini: ${providerMessage}`
      });
    }

    const answer = (data?.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return res.status(502).json({ error: "وصل رد فارغ من Gemini. حاول برسالة أخرى." });
    }
    res.json({ success: true, answer, model: data.modelVersion || GEMINI_MODEL });
  } catch (error) {
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    res.status(502).json({
      error: timedOut ? "استغرق Gemini وقتًا طويلًا. حاول مرة أخرى." : "تعذر الاتصال بخدمة Gemini. تحقق من اتصال الخادم."
    });
  }
});

// Text-to-video connector. It requires a compatible ComfyUI server and workflow.
app.post("/api/generate", upload.single("image"), async (req, res) => {
  if (!COMFY_URL || !COMFY_WORKFLOW) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(503).json({
      error: "محرك الفيديو غير مربوط بعد. يلزم إعداد COMFY_URL و COMFY_WORKFLOW في Render."
    });
  }

  const mode = String(req.body.mode || "text");
  if (mode !== "text") {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(501).json({
      error: "ميزة الصورة إلى فيديو وإكمال الفيديو لم تُربط بعد بمحرك يدعم هذه الوظائف."
    });
  }
  if (req.file) {
    fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(501).json({
      error: "رفع الصور المرجعية غير موصول بالـ workflow الحالي. يمكن استخدام وصف نصي فقط حاليًا."
    });
  }

  const promptText = String(req.body.prompt || "").trim();
  if (!promptText) return res.status(400).json({ error: "اكتب وصف المشهد أولاً." });

  let workflow;
  try {
    workflow = JSON.parse(fs.readFileSync(path.resolve(COMFY_WORKFLOW), "utf8"));
  } catch {
    return res.status(500).json({ error: "ملف workflow غير صالح أو غير موجود على الخادم." });
  }

  const promptNode = String(req.body.promptNode || "");
  const promptInput = String(req.body.promptInput || "text");
  if (!promptNode || !workflow[promptNode]?.inputs || !(promptInput in workflow[promptNode].inputs)) {
    return res.status(400).json({
      error: "رقم عقدة النص أو اسم مدخل النص غير صحيح في workflow."
    });
  }
  workflow[promptNode].inputs[promptInput] = promptText;

  try {
    const r = await fetch(`${COMFY_URL}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: CLIENT_ID }),
      signal: AbortSignal.timeout(30_000)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      return res.status(502).json({ error: data?.error?.message || "رفض محرك الفيديو المهمة." });
    }
    res.json({ success: true, prompt_id: data.prompt_id, message: "تم إرسال المهمة إلى محرك الفيديو." });
  } catch {
    res.status(502).json({ error: "تعذر الاتصال بخادم ComfyUI." });
  }
});

app.get("/api/history/:id", async (req, res) => {
  if (!COMFY_URL) return res.status(503).json({ error: "محرك الفيديو غير مربوط." });
  try {
    const r = await fetch(`${COMFY_URL}/history/${encodeURIComponent(req.params.id)}`);
    const data = await r.json();
    res.status(r.status).json(data);
  } catch {
    res.status(502).json({ error: "تعذر جلب حالة المهمة." });
  }
});

app.get("/api/output", async (req, res) => {
  if (!COMFY_URL) return res.status(503).send("محرك الفيديو غير مربوط");
  const q = new URLSearchParams({
    filename: String(req.query.filename || ""),
    subfolder: String(req.query.subfolder || ""),
    type: String(req.query.type || "output")
  });
  try {
    const r = await fetch(`${COMFY_URL}/view?${q}`);
    if (!r.ok) return res.status(r.status).send("الملف غير متاح");
    res.set("Content-Type", r.headers.get("content-type") || "application/octet-stream");
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.status(502).send("تعذر جلب الفيديو");
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "حجم الملف أكبر من الحد المسموح." });
  }
  res.status(400).json({ error: err.message || "حدث خطأ في الطلب." });
});

app.listen(PORT, () => console.log(`HAKIM FLOW AI running on port ${PORT}`));
