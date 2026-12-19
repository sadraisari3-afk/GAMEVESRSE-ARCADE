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
    signal: AbortSignal.timeout(8500),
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
  const providers = [
    { name: "google-cloud", run: () => googleCloudTranslate(text) },
    { name: "google-translate", run: () => googleWebTranslate("https://translate.googleapis.com", text) },
    { name: "google-translate-web", run: () => googleWebTranslate("https://translate.google.com", text) },
    { name: "mymemory", run: () => myMemoryTranslate(text) },
  ];

  const activeProviders = providers.filter((provider) =>
    provider.name !== "google-cloud" || Boolean(process.env.GOOGLE_TRANSLATE_API_KEY)
  );

  try {
    return await Promise.any(activeProviders.map(async (provider) => {
      try {
        const translation = await provider.run();
        return { translation, provider: provider.name };
      } catch (error) {
        if (error && typeof error === "object") error.provider = provider.name;
        throw error;
      }
    }));
  } catch (aggregate) {
    const failures = Array.isArray(aggregate?.errors)
      ? aggregate.errors.map((error) =>
          (error?.provider || "unknown") + ":" + (error?.code || error?.message || "failed")
        )
      : ["unknown:failed"];
    console.error("[VOICEVERSE] all translation providers failed", failures.join(" | "));
    throw new Error("ALL_TRANSLATION_PROVIDERS_FAILED");
  }
}

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, service: "VOICEVERSE AI" });
});


app.get("/api/translate-check", async (_req, res) => {
  const sample = "سلام دنیا";
  const checks = [
    { name: "Google Cloud", enabled: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY), run: () => googleCloudTranslate(sample) },
    { name: "Google Translate API host", enabled: true, run: () => googleWebTranslate("https://translate.googleapis.com", sample) },
    { name: "Google Translate web host", enabled: true, run: () => googleWebTranslate("https://translate.google.com", sample) },
    { name: "MyMemory fallback", enabled: true, run: () => myMemoryTranslate(sample) }
  ];

  const results = await Promise.all(checks.map(async (check) => {
    if (!check.enabled) return { provider: check.name, status: "not_configured" };
    try {
      const translation = await check.run();
      return { provider: check.name, status: "ok", translation };
    } catch (error) {
      return {
        provider: check.name,
        status: "failed",
        code: String(error?.code || error?.cause?.code || "REQUEST_FAILED"),
        message: String(error?.message || "Request failed").slice(0, 180)
      };
    }
  }));

  const ok = results.some((result) => result.status === "ok");
  res.set("Cache-Control", "no-store");
  return res.status(ok ? 200 : 502).json({
    ok,
    test: sample,
    renderRegion: "Frankfurt",
    results
  });
});

app.post("/api/translate", rateLimit, async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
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
  } catch {
    return res.status(502).json({
      error: "همهٔ مسیرهای ترجمه پاسخ ندادند. اتصال را بررسی کن و دوباره امتحان کن.",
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
