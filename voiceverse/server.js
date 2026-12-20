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

const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_TEXT_LENGTH = 1500;
const PROVIDER_TIMEOUT_MS = 3800;
const TOTAL_TRANSLATION_BUDGET_MS = 17000;
const translationCache = new Map();
const requestCounts = new Map();

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip || "unknown";
  const item = requestCounts.get(key) || { startedAt: now, count: 0 };

  if (now - item.startedAt >= 60_000) {
    item.startedAt = now;
    item.count = 0;
  }
  item.count += 1;
  requestCounts.set(key, item);

  if (requestCounts.size > 5000) {
    for (const [ip, record] of requestCounts) {
      if (now - record.startedAt > 120_000) requestCounts.delete(ip);
    }
  }

  if (item.count > 120) {
    res.set("Retry-After", "60");
    return res.status(429).json({
      error: "درخواست‌های زیادی پشت سر هم ارسال شده. یک دقیقه صبر کن و دوباره امتحان کن.",
    });
  }
  return next();
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function readGoogleTranslation(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return "";
  return payload[0]
    .map((part) => Array.isArray(part) && typeof part[0] === "string" ? part[0] : "")
    .join("")
    .trim();
}

async function googleCloudTranslate(text, timeoutMs) {
  const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  if (!apiKey) throw Object.assign(new Error("Google Cloud key is not configured"), { code: "NOT_CONFIGURED" });

  const response = await fetch("https://translation.googleapis.com/language/translate/v2", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
    },
    body: JSON.stringify({ q: text, source: "fa", target: "en", format: "text" }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw Object.assign(new Error("Google Cloud Translation request failed"), { code: "GOOGLE_CLOUD_" + response.status });
  }

  const payload = await response.json();
  const translation = String(payload?.data?.translations?.[0]?.translatedText || "").trim();
  if (!translation) throw Object.assign(new Error("Google Cloud returned empty text"), { code: "EMPTY_RESPONSE" });
  return translation;
}

async function googleWebTranslate(host, text, timeoutMs) {
  const endpoint = new URL("/translate_a/single", host);
  endpoint.searchParams.set("client", "gtx");
  endpoint.searchParams.set("sl", "fa");
  endpoint.searchParams.set("tl", "en");
  endpoint.searchParams.set("dt", "t");
  endpoint.searchParams.set("q", text);

  const response = await fetch(endpoint, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; VOICEVERSE-AI/3.0)",
      "Accept": "application/json, text/plain, */*",
      "Referer": "https://translate.google.com/",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw Object.assign(new Error("Google Translate endpoint failed"), { code: "GOOGLE_WEB_" + response.status });
  }

  const translation = readGoogleTranslation(await response.json());
  if (!translation) throw Object.assign(new Error("Google Translate returned empty text"), { code: "EMPTY_RESPONSE" });
  return translation;
}

async function myMemoryTranslate(text, timeoutMs) {
  const endpoint = new URL("https://api.mymemory.translated.net/get");
  endpoint.searchParams.set("q", text);
  endpoint.searchParams.set("langpair", "fa|en");

  const response = await fetch(endpoint, {
    headers: { "User-Agent": "VOICEVERSE-AI/3.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok || Number(payload?.responseStatus) !== 200) {
    throw Object.assign(new Error("Fallback translation provider failed"), {
      code: "MYMEMORY_" + (response.status || payload?.responseStatus || "ERROR"),
    });
  }

  const translation = decodeHtmlEntities(
    payload?.responseData?.translatedText || payload?.matches?.[0]?.translation
  );
  if (!translation) throw Object.assign(new Error("Fallback returned empty text"), { code: "EMPTY_RESPONSE" });
  return translation;
}

async function translateWithFallbacks(text) {
  const providers = [
    ...(process.env.GOOGLE_TRANSLATE_API_KEY
      ? [{ name: "google-cloud", run: (timeout) => googleCloudTranslate(text, timeout) }]
      : []),
    { name: "google-translate", run: (timeout) => googleWebTranslate("https://translate.googleapis.com", text, timeout) },
    { name: "google-translate-web", run: (timeout) => googleWebTranslate("https://translate.google.com", text, timeout) },
    { name: "mymemory", run: (timeout) => myMemoryTranslate(text, timeout) },
  ];

  const startedAt = Date.now();
  const failures = [];

  for (const provider of providers) {
    const remainingMs = TOTAL_TRANSLATION_BUDGET_MS - (Date.now() - startedAt);
    if (remainingMs <= 300) break;

    try {
      const result = await provider.run(Math.min(PROVIDER_TIMEOUT_MS, remainingMs - 150));
      return { translation: result, provider: provider.name };
    } catch (error) {
      failures.push({
        provider: provider.name,
        code: String(error?.code || error?.cause?.code || (error?.name === "TimeoutError" ? "TIMEOUT" : "REQUEST_FAILED")),
      });
    }
  }

  console.error("[VOICEVERSE] all translation providers failed", JSON.stringify({
    elapsedMs: Date.now() - startedAt,
    failures,
  }));

  const error = new Error("ALL_TRANSLATION_PROVIDERS_FAILED");
  error.providerFailures = failures;
  throw error;
}

function readInput(req) {
  const value = req.method === "GET" ? req.query.text : req.body?.text;
  return typeof value === "string" ? value.trim() : "";
}

async function handleTranslate(req, res) {
  const text = readInput(req);

  if (!text) {
    return res.status(400).json({ error: "اول متن فارسی را وارد کن." });
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return res.status(413).json({ error: "متن خیلی طولانی است؛ کوتاه‌ترش کن." });
  }

  const cached = translationCache.get(text);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL_MS) {
    res.set("Cache-Control", "no-store");
    return res.json({
      translation: cached.translation,
      provider: cached.provider,
      cached: true,
    });
  }

  const requestId = Math.random().toString(36).slice(2, 10);
  const startedAt = Date.now();
  console.log("[VOICEVERSE] translation request", {
    requestId,
    method: req.method,
    textLength: text.length,
  });

  try {
    const result = await translateWithFallbacks(text);
    translationCache.set(text, {
      translation: result.translation,
      provider: result.provider,
      createdAt: Date.now(),
    });

    if (translationCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = translationCache.keys().next().value;
      if (oldestKey) translationCache.delete(oldestKey);
    }

    res.set("Cache-Control", "no-store");
    console.log("[VOICEVERSE] translation success", {
      requestId,
      provider: result.provider,
      elapsedMs: Date.now() - startedAt,
    });

    return res.json({
      translation: result.translation,
      provider: result.provider,
      cached: false,
    });
  } catch (error) {
    console.error("[VOICEVERSE] translation failed", {
      requestId,
      elapsedMs: Date.now() - startedAt,
      failures: error?.providerFailures || [],
    });

    return res.status(502).json({
      error: "سرویس‌های ترجمه پاسخ ندادند. کمی بعد دوباره امتحان کن.",
      failures: error?.providerFailures || [],
    });
  }
}

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, service: "VOICEVERSE AI" });
});

app.get("/api/translate-check", async (req, res) => {
  const sample = typeof req.query.text === "string" && req.query.text.trim()
    ? req.query.text.trim().slice(0, 250)
    : "سلام دنیا";

  try {
    const result = await translateWithFallbacks(sample);
    res.set("Cache-Control", "no-store");
    return res.json({
      ok: true,
      test: sample,
      translation: result.translation,
      provider: result.provider,
    });
  } catch (error) {
    res.set("Cache-Control", "no-store");
    return res.status(502).json({
      ok: false,
      test: sample,
      googleCloudConfigured: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY),
      failures: error?.providerFailures || [],
    });
  }
});

app.get("/api/translate", rateLimit, handleTranslate);
app.post("/api/translate", rateLimit, handleTranslate);

app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"],
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
  setHeaders(res, filePath) {
    if (filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-store, max-age=0");
    }
  },
}));

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("VOICEVERSE AI listening on port " + PORT);
});