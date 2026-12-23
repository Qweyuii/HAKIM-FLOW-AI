const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const upload = multer({ dest: path.join(__dirname, "uploads"), limits: { fileSize: 100 * 1024 * 1024 } });
const PORT = process.env.PORT || 3000;
const COMFY_URL = (process.env.COMFY_URL || "").replace(/\/$/, "");
const COMFY_WORKFLOW = process.env.COMFY_WORKFLOW || "";
const CLIENT_ID = crypto.randomUUID();

app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/status", (_req, res) => {
  res.json({
    app: "HAKIM FLOW AI",
    connected: Boolean(COMFY_URL && COMFY_WORKFLOW),
    provider: "ComfyUI (self-hosted)",
    note: "Video generation requires a compatible ComfyUI server, workflow, and model."
  });
});

app.post("/api/generate", upload.single("image"), async (req, res) => {
  if (!COMFY_URL || !COMFY_WORKFLOW) {
    return res.status(503).json({
      error: "لم يتم ربط محرك التوليد بعد. أضف COMFY_URL و COMFY_WORKFLOW في إعدادات الخادم."
    });
  }
  let workflow;
  try { workflow = JSON.parse(fs.readFileSync(path.resolve(COMFY_WORKFLOW), "utf8")); }
  catch { return res.status(500).json({ error: "ملف workflow غير صالح أو غير موجود." }); }

  const promptText = String(req.body.prompt || "").trim();
  if (!promptText) return res.status(400).json({ error: "اكتب وصف المشهد أولاً." });

  // Generic safe injection: update text fields already present in the workflow.
  // Exact node mapping depends on the installed ComfyUI video model/workflow.
  const promptNode = req.body.promptNode;
  if (promptNode && workflow[promptNode]?.inputs) {
    const inputKey = req.body.promptInput || "text";
    if (inputKey in workflow[promptNode].inputs) workflow[promptNode].inputs[inputKey] = promptText;
  } else {
    return res.status(400).json({
      error: "حدد رقم عقدة النص ومفتاح الإدخال المطابقين لملف ComfyUI workflow.",
      hint: "تختلف عقد النص والصورة والفيديو حسب نموذج ComfyUI المستخدم."
    });
  }

  try {
    const r = await fetch(`${COMFY_URL}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: CLIENT_ID })
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.error || "تعذر إرسال المهمة إلى محرك التوليد." });
    res.json({ success: true, prompt_id: data.prompt_id, message: "تم إرسال المهمة إلى محرك التوليد." });
  } catch {
    res.status(502).json({ error: "تعذر الاتصال بخادم ComfyUI. تحقق من عنوان الخادم واتصاله." });
  }
});

app.get("/api/history/:id", async (req, res) => {
  if (!COMFY_URL) return res.status(503).json({ error: "محرك التوليد غير مربوط." });
  try {
    const r = await fetch(`${COMFY_URL}/history/${encodeURIComponent(req.params.id)}`);
    const data = await r.json();
    res.json(data);
  } catch { res.status(502).json({ error: "تعذر جلب حالة المهمة." }); }
});

app.get("/api/output", async (req, res) => {
  if (!COMFY_URL) return res.status(503).send("ComfyUI غير مربوط");
  const q = new URLSearchParams({
    filename: String(req.query.filename || ""),
    subfolder: String(req.query.subfolder || ""),
    type: String(req.query.type || "output")
  });
  try {
    const r = await fetch(`${COMFY_URL}/view?${q}`);
    if (!r.ok) return res.status(r.status).send("الملف غير متاح");
    res.set("Content-Type", r.headers.get("content-type") || "application/octet-stream");
    const b = Buffer.from(await r.arrayBuffer());
    res.send(b);
  } catch { res.status(502).send("تعذر جلب الفيديو"); }
});

app.listen(PORT, () => console.log(`HAKIM FLOW AI running on ${PORT}`));