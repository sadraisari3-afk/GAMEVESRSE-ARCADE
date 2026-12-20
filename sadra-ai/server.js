'use strict';
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit').rateLimit;
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', "'wasm-unsafe-eval'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    mediaSrc: ["'self'", 'blob:'],
    connectSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://storage.googleapis.com', 'https://openrouter.ai'],
    workerSrc: ["'self'", 'blob:'],
    fontSrc: ["'self'", 'data:']
  }},
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(express.json({ limit: '24kb' }));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'درخواست‌ها خیلی سریع فرستاده شدند؛ یک دقیقه بعد دوباره امتحان کن.' }
});

app.get('/healthz', (_req, res) => res.status(200).json({ ok: true, app: 'SADRA AI' }));

app.post('/api/chat', chatLimiter, async (req, res) => {
  const apiKey = req.get('x-openrouter-key');
  if (typeof apiKey !== 'string' || apiKey.length < 20 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    return res.status(400).json({ error: 'کلید OpenRouter را در بخش تنظیمات وارد کن. کلید در برنامه ذخیره نمی‌شود.' });
  }

  const incoming = req.body && req.body.messages;
  if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > 16) {
    return res.status(400).json({ error: 'پیام‌های گفتگو معتبر نیستند.' });
  }
  const messages = [];
  for (const item of incoming) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      return res.status(400).json({ error: 'ساختار پیام معتبر نیست.' });
    }
    const content = item.content.trim();
    if (!content || content.length > 4000) {
      return res.status(400).json({ error: 'هر پیام باید کمتر از ۴۰۰۰ نویسه باشد.' });
    }
    messages.push({ role: item.role, content });
  }

  const systemPrompt = [
    'You are SADRA AI, a helpful, friendly assistant. The user may speak Persian or English; reply in the language they use.',
    'Be accurate. If you are unsure, say so. Do not invent current facts, citations, or capabilities.',
    'The audience includes teenagers aged 13–17. Keep responses age-appropriate. Do not provide sexual content, self-harm instructions, weapon guidance, dangerous challenges, or instructions for illegal activity. Offer safe alternatives when needed.',
    'Do not claim to see, hear, remember, or know anything that was not included in the conversation. The camera is processed only in the browser and its video is never sent with chat messages.',
    'There is no persistent chat memory. Use only the messages in the current request.'
  ].join(' ');

  try {
    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': `https://${req.get('host') || 'sadra-ai.onrender.com'}`,
        'X-Title': 'SADRA AI'
      },
      body: JSON.stringify({
        model: 'openrouter/free',
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        temperature: 0.7,
        max_tokens: 800
      }),
      signal: AbortSignal.timeout(45000)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) {
        return res.status(401).json({ error: 'کلید معتبر نیست یا دسترسی مدل فعال نشده است.' });
      }
      if (upstream.status === 429) {
        return res.status(429).json({ error: 'سقف درخواست‌های رایگان فعلاً پر شده؛ بعداً دوباره امتحان کن.' });
      }
      return res.status(502).json({ error: 'سرویس مدل الان پاسخ نداد؛ کمی بعد دوباره امتحان کن.' });
    }
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      return res.status(502).json({ error: 'مدل پاسخ متنی معتبری برنگرداند.' });
    }
    return res.json({ answer: answer.trim() });
  } catch (error) {
    const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return res.status(504).json({ error: timedOut ? 'پاسخ مدل بیش از حد طول کشید؛ دوباره امتحان کن.' : 'اتصال به سرویس مدل برقرار نشد.' });
  }
});

app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: '1h', index: 'index.html' }));
app.use((_req, res) => res.status(404).send('Not found'));

app.listen(PORT, '0.0.0.0', () => console.log(`SADRA AI listening on port ${PORT}`));