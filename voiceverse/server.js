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
  if (record.count > 120) {
    res.set("Retry-After", "60");
    console.warn("[VOICEVERSE] translation rate limited", { ip: key });
    return res.status(429).json({ error: "درخواست‌های زیادی پشت سر هم ارسال شده. یک دقیقه صبر کن و دوباره بزن." });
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

function decodeMyMemoryText(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function googleCloudTranslate(text) {
  const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  if (!apiKey) throw new Error("GOOGLE_TRANSLATE_API_KEY_NOT_CONFIGURED");

  const response = await fetch("https://translation.googleapis.com/language/translate/v2", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
    },
    body: JSON.stringify({ q: text, source: "fa", target: "en", format: "text" }),
    signal: AbortSignal.timeout(5500),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Google Cloud Translation request failed");
    error.code = "GOOGLE_CLOUD_" + response.status;
    throw error;
  }
  const translated = String(payload?.data?.translations?.[0]?.translatedText || "").trim();
  if (!translated) throw new Error("Google Cloud Translation returned empty text");
  return translated;
}

async function googleWebTranslate(host, text) {
  const endpoint = new URL("/translate_a/single", host);
  endpoint.searchParams.set("client", "gtx");
  endpoint.searchParams.set("sl", "fa");
  endpoint.searchParams.set("tl", "en");
  endpoint.searchParams.set("dt", "t");
  endpoint.searchParams.set("q", text);

  const response = await fetch(endpoint, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; VOICEVERSE/2.0)",
      "Accept": "application/json, text/plain, */*",
      "Referer": "https://translate.google.com/",
    },
    signal: AbortSignal.timeout(8500),
  });
  if (!response.ok) {
    const error = new Error("Google Translate web endpoint failed");
    error.code = "GOOGLE_WEB_" + response.status;
    throw error;
  }
  const translated = cleanGooglePayload(await response.json());
  if (!translated) throw new Error("Google Translate returned empty text");
  return translated;
}

async function myMemoryTranslate(text) {
  const endpoint = new URL("https://api.mymemory.translated.net/get");
  endpoint.searchParams.set("q", text);
  endpoint.searchParams.set("langpair", "fa|en");

  const response = await fetch(endpoint, {
    headers: { "User-Agent": "VOICEVERSE/2.0" },
    signal: AbortSignal.timeout(8500),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || Number(payload?.responseStatus) !== 200) {
    const error = new Error("Fallback translation provider failed");
    error.code = "MYMEMORY_" + (response.status || payload?.responseStatus || "ERROR");
    throw error;
  }
  const translated = decodeMyMemoryText(
    payload?.responseData?.translatedText || payload?.matches?.[0]?.translation
  );
  if (!translated) throw new Error("Fallback translation returned empty text");
  return translated;
}


async function translateWithFallbacks(text) {
  // Race the Google endpoints: the first healthy endpoint wins instead of waiting
  // through several slow sequential timeouts on mobile connections.
  const failures = [];
  const googleProviders = [
    ...(process.env.GOOGLE_TRANSLATE_API_KEY
      ? [{ name: "google-cloud", run: () => googleCloudTranslate(text) }]
      : []),
    { name: "google-translate", run: () => googleWebTranslate("https://translate.googleapis.com", text) },
    { name: "google-translate-web", run: () => googleWebTranslate("https://translate.google.com", text) }
  ];

  const attempts = googleProviders.map(async (provider) => {
    try {
      const translation = await provider.run();
      return { translation, provider: provider.name };
    } catch (error) {
      failures.push({
        provider: provider.name,
        code: String(error?.code || error?.cause?.code || "REQUEST_FAILED"),
        message: String(error?.message || "Request failed").slice(0, 160)
      });
      throw error;
    }
  });

  try {
    return await Promise.any(attempts);
  } catch {
    try {
      return { translation: await myMemoryTranslate(text), provider: "mymemory" };
    } catch (error) {
      failures.push({
        provider: "mymemory",
        code: String(error?.code || error?.cause?.code || "REQUEST_FAILED"),
        message: String(error?.message || "Request failed").slice(0, 160)
      });
    }
  }

  console.error("[VOICEVERSE] all translation providers failed", JSON.stringify(failures));
  const error = new Error("ALL_TRANSLATION_PROVIDERS_FAILED");
  error.providerFailures = failures;
  throw error;
}

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, service: "VOICEVERSE AI" });
});



app.get("/api/translate-check", async (req, res) => {
  const sample = typeof req.query.text === "string" && req.query.text.trim()
    ? req.query.text.trim().slice(0, 250)
    : "امروز هوا خیلی خوب است و من می‌خواهم به دوستم کمک کنم.";
  try {
    const result = await translateWithFallbacks(sample);
    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      ok: true,
      test: sample,
      translation: result.translation,
      provider: result.provider,
      message: "Translation provider answered successfully."
    });
  } catch (error) {
    res.set("Cache-Control", "no-store");
    return res.status(502).json({
      ok: false,
      test: sample,
      message: "All translation providers failed from the Render server.",
      googleCloudConfigured: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY),
      failures: error?.providerFailures || []
    });
  }
});


app.get("/api/translate", async (req, res) => {
  const text = typeof req.query.text === "string" ? req.query.text.trim() : "";
  if (!text) return res.status(400).json({ error: "اول متن فارسی را وارد کن." });
  if (text.length > 1500) return res.status(413).json({ error: "متن خیلی طولانی است؛ کوتاه‌ترش کن." });

  const cacheKey = text;
  const cached = translationCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL) {
    res.set("Cache-Control", "no-store");
    return res.json({ translation: cached.translation, provider: cached.provider, cached: true });
  }

  const requestId = Math.random().toString(36).slice(2, 10);
  const startedAt = Date.now();
  console.log("[VOICEVERSE] GET translate request", { requestId, length: text.length });

  try {
    const result = await translateWithFallbacks(text);
    translationCache.set(cacheKey, {
      translation: result.translation,
      provider: result.provider,
      createdAt: Date.now()
    });
    if (translationCache.size > 500) {
      const oldest = translationCache.keys().next().value;
      if (oldest) translationCache.delete(oldest);
    }
    res.set("Cache-Control", "no-store");
    console.log("[VOICEVERSE] GET translate success", {
      requestId,
      provider: result.provider,
      elapsedMs: Date.now() - startedAt
    });
    return res.json({
      translation: result.translation,
      provider: result.provider,
      cached: false
    });
  } catch (error) {
    console.error("[VOICEVERSE] GET translate failed", {
      requestId,
      elapsedMs: Date.now() - startedAt,
      failures: error?.providerFailures || []
    });
    return res.status(502).json({
      error: "ترجمه از سرور انجام نشد.",
      failures: error?.providerFailures || []
    });
  }
});

app.post("/api/translate", rateLimit, async (req, res) => {
  const requestId = Math.random().toString(36).slice(2, 10);
  const startedAt = Date.now();
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  console.log("[VOICEVERSE] translate request", { requestId, length: text.length });
  if (!text) return res.status(400).json({ error: "اول به فارسی صحبت کن یا متن بنویس." });
  if (text.length > 1500) return res.status(413).json({ error: "متن خیلی طولانی است؛ لطفاً آن را کوتاه‌تر بگو." });

  const cacheKey = text;
  const cached = translationCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL) {
    res.set("Cache-Control", "no-store");
    return res.json({
      translation: cached.translation,
      provider: cached.provider,
      cached: true,
    });
  }

  try {
    const result = await translateWithFallbacks(text);
    console.log("[VOICEVERSE] translate success", {
      requestId,
      provider: result.provider,
      elapsedMs: Date.now() - startedAt
    });
    translationCache.set(cacheKey, {
      translation: result.translation,
      provider: result.provider,
      createdAt: Date.now(),
    });
    if (translationCache.size > 500) {
      const oldest = translationCache.keys().next().value;
      if (oldest) translationCache.delete(oldest);
    }
    res.set("Cache-Control", "no-store");
    return res.json({
      translation: result.translation,
      provider: result.provider,
      cached: false,
    });
  } catch (error) {
    console.error("[VOICEVERSE] translate failed", {
      requestId,
      elapsedMs: Date.now() - startedAt,
      failures: error?.providerFailures || []
    });
    return res.status(502).json({
      error: "همهٔ مسیرهای ترجمه پاسخ ندادند. اتصال را بررسی کن و دوباره امتحان کن.",
      failures: error?.providerFailures || [],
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
