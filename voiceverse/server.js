import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 10000);

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
}));
app.use(express.json({ limit: "32kb" }));

const requests = new Map();
const CACHE_TTL = 1000 * 60 * 30;
const translationCache = new Map();

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip || "unknown";
  const record = requests.get(key) || { start: now, count: 0 };
  if (now - record.start > 60_000) {
    record.start = now;
    record.count = 0;
  }
  record.count += 1;
  requests.set(key, record);
  if (record.count > 30) {
    return res.status(429).json({ error: "تعداد درخواست‌ها زیاد است. یک دقیقه دیگر دوباره امتحان کن." });
  }
  next();
}

function cleanGooglePayload(data) {
  if (!Array.isArray(data) || !Array.isArray(data[0])) return "";
  return data[0]
    .map((part) => Array.isArray(part) && typeof part[0] === "string" ? part[0] : "")
    .join("")
    .trim();
}

async function googleTranslate(text) {
  const endpoint = new URL("https://translate.googleapis.com/translate_a/single");
  endpoint.searchParams.set("client", "gtx");
  endpoint.searchParams.set("sl", "fa");
  endpoint.searchParams.set("tl", "en");
  endpoint.searchParams.set("dt", "t");
  endpoint.searchParams.set("q", text);

  const upstream = await fetch(endpoint, {
    headers: { "User-Agent": "VOICEVERSE/1.0" },
    signal: AbortSignal.timeout(7_000),
  });
  if (!upstream.ok) throw new Error("Primary translation provider unavailable");
  const translation = cleanGooglePayload(await upstream.json());
  if (!translation) throw new Error("Primary translation returned no text");
  return translation;
}

async function fallbackTranslate(text) {
  const endpoint = new URL("https://api.mymemory.translated.net/get");
  endpoint.searchParams.set("q", text);
  endpoint.searchParams.set("langpair", "fa|en");
  const upstream = await fetch(endpoint, { signal: AbortSignal.timeout(7_000) });
  if (!upstream.ok) throw new Error("Fallback translation provider unavailable");
  const payload = await upstream.json();
  const translation = String(payload?.responseData?.translatedText || "").trim();
  if (!translation || payload?.responseStatus !== 200) throw new Error("Fallback translation returned no text");
  return translation;
}

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, service: "VOICEVERSE AI" });
});

app.post("/api/translate", rateLimit, async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) return res.status(400).json({ error: "اول به فارسی صحبت کن یا متن بنویس." });
  if (text.length > 1500) return res.status(413).json({ error: "متن خیلی طولانی است؛ لطفاً آن را کوتاه‌تر بگو." });

  const cacheKey = text;
  const cached = translationCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL) {
    return res.json({ translation: cached.translation, cached: true });
  }

  try {
    let translation;
    try {
      translation = await googleTranslate(text);
    } catch {
      translation = await fallbackTranslate(text);
    }

    translationCache.set(cacheKey, { translation, createdAt: Date.now() });
    if (translationCache.size > 500) {
      const oldest = translationCache.keys().next().value;
      if (oldest) translationCache.delete(oldest);
    }
    res.set("Cache-Control", "no-store");
    return res.json({ translation, cached: false });
  } catch {
    console.error("[VOICEVERSE] translation providers failed");
    return res.status(502).json({
      error: "سرویس ترجمه در دسترس نیست. اتصال اینترنت را بررسی کن و دوباره امتحان کن.",
    });
  }
});

app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"],
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
  setHeaders(res, filePath) {
    // Always revalidate HTML so users receive the latest layout and asset URLs.
    if (filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-store, max-age=0");
    }
  },
}));

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`VOICEVERSE listening on port ${PORT}`);
});
