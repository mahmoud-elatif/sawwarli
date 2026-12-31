/* ============================================================
   صوّرلي — طبقة الموديلات
   سلسلة موديلات مجانية مع fallback أوتوماتيك + ترجمة من المصري
   ============================================================ */

const SIZES = {
  square: { label: 'مربع',    w: 1024, h: 1024, out: { w: 1080, h: 1080 } },
  story:  { label: 'ستوري',   w: 768,  h: 1365, out: { w: 1080, h: 1920 } },
  post:   { label: 'بوست',    w: 1024, h: 1280, out: { w: 1080, h: 1350 } }
};

const STYLE_WORDS = {
  none:      '',
  realistic: 'photorealistic photograph',
  cinematic: 'cinematic film still',
  cartoon:   'cartoon illustration',
  '3d':      '3D render',
  oil:       'oil painting'
};

/* ---------- سلسلة الموديلات المجانية (بالترتيب) ---------- */
const MODEL_CHAIN = [
  {
    id: 'flux-dev',
    name: 'FLUX.1-dev',
    kind: 'gradio',
    space: 'black-forest-labs-flux-1-dev',
    timeout: 75000,
    build: (prompt, seed, w, h) => [prompt, seed, false, w, h, 3.5, 8]
  },
  {
    id: 'flux-schnell',
    name: 'FLUX.1-schnell',
    kind: 'gradio',
    space: 'black-forest-labs-flux-1-schnell',
    timeout: 75000,
    build: (prompt, seed, w, h) => [prompt, seed, false, w, h, 4]
  },
  {
    id: 'pollinations',
    name: 'Pollinations · sana',
    kind: 'pollinations',
    timeout: 70000
  }
];

/* ---------- أدوات عامة ---------- */
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout:' + label)), ms);
    promise.then(v => { clearTimeout(t); resolve(v); },
                 e => { clearTimeout(t); reject(e); });
  });
}

async function isValidImage(blob) {
  if (!blob || blob.size < 4000) return false;
  if (blob.type && !blob.type.startsWith('image/')) return false;
  try {
    const bmp = await createImageBitmap(blob);
    const ok = bmp.width >= 128 && bmp.height >= 128;
    bmp.close && bmp.close();
    return ok;
  } catch (_) {
    return false;
  }
}

/* ============================================================
   الترجمة: مصري → برومبت إنجليزي دقيق
   ١) موديل لغوي مجاني (Pollinations text) — بيفهم المصري ويحافظ على التفاصيل
   ٢) MyMemory (ترجمة حرفية سريعة) — لو الموديل وقع
   ٣) النص زي ما هو
   ============================================================ */

const LLM_SYSTEM = [
  'You convert Egyptian colloquial Arabic requests into ONE English prompt for an image generation model.',
  'Rules:',
  '- Keep EVERY detail the user mentioned: subjects, count, colors, clothes, place, time of day, mood, camera, style.',
  '- Never invent a different subject and never drop a detail.',
  '- Never add camera, lens, lighting or quality words the user did not ask for.',
  '- Keep the gender the Arabic implies. If the Arabic is gender-neutral, use neutral wording such as "people"; never invent a gender.',
  '- If the request mentions a number of people, do not rely on the number alone: state the total, then place each person (for example "exactly three men: one in the foreground typing on a laptop, two behind him looking at a large monitor").',
  '- If the request is vague, add only neutral framing, not new objects.',
  '- Output ONLY the English prompt, one or two sentences, no quotes, no labels, no explanation, no Arabic.'
].join(' ');

function cleanLLMOutput(raw) {
  let out = (raw || '').trim();
  out = out.split(/\n\s*\n/)[0];                 // أول فقرة بس
  out = out.replace(/^(here('| i)s|sure|prompt:|english prompt:)\s*/i, '');
  out = out.replace(/^["'`]+|["'`]+$/g, '').trim();
  out = out.replace(/\s+/g, ' ');
  return out;
}

async function translateWithLLM(text) {
  const url = 'https://text.pollinations.ai/' + encodeURIComponent(text) +
    '?model=openai&system=' + encodeURIComponent(LLM_SYSTEM);
  const res = await withTimeout(fetch(url), 9000, 'llm');
  if (!res.ok) throw new Error('llm_http_' + res.status);
  const out = cleanLLMOutput(await res.text());
  if (!out || out.length < 8 || /[\u0600-\u06FF]/.test(out)) throw new Error('llm_bad');
  if (/FREE_LIMIT|rate limit|Too Many Requests/i.test(out)) throw new Error('llm_limit');
  return out;
}

async function translateChunk(text) {
  const url = 'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(text) + '&langpair=ar|en';
  const res = await withTimeout(fetch(url), 6000, 'translate');
  if (!res.ok) throw new Error('translate_http_' + res.status);
  const data = await res.json();
  if (data.quotaFinished) throw new Error('translate_quota');
  const out = (data.responseData && data.responseData.translatedText) || '';
  if (!out || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) throw new Error('translate_empty');
  return out;
}

async function translateWithMyMemory(text) {
  if (text.length <= 450) return await translateChunk(text);
  const parts = text.match(/[^.!?،؛\n]{1,450}/g) || [text.slice(0, 450)];
  const out = [];
  for (const p of parts) out.push(await translateChunk(p.trim()));
  return out.join(' ');
}

/* كاش محلي: نفس الطلب مايتترجمش مرتين */
const TR_CACHE_KEY = 'sawwarli_tr_v1';

function readCache() {
  try { return JSON.parse(localStorage.getItem(TR_CACHE_KEY) || '{}'); } catch (_) { return {}; }
}
function writeCache(map) {
  try {
    const keys = Object.keys(map);
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((k) => delete map[k]);
    localStorage.setItem(TR_CACHE_KEY, JSON.stringify(map));
  } catch (_) {}
}
function cacheKey(text) { return text.trim().toLowerCase(); }

async function toEnglishPrompt(arabicText) {
  const text = (arabicText || '').trim();
  if (!text) throw new Error('empty_prompt');
  if (!/[\u0600-\u06FF]/.test(text)) return { text, translated: false, via: 'none' };

  const cache = readCache();
  const hit = cache[cacheKey(text)];
  if (hit) return { text: hit, translated: true, via: 'cache' };

  try {
    const t = await translateWithLLM(text);
    cache[cacheKey(text)] = t; writeCache(cache);
    return { text: t, translated: true, via: 'llm' };
  } catch (e1) {
    try {
      const t = await translateWithMyMemory(text);
      cache[cacheKey(text)] = t; writeCache(cache);
      return { text: t, translated: true, via: 'mymemory' };
    } catch (e2) {
      return { text, translated: false, via: 'none', translateFailed: true };
    }
  }
}

function buildFinalPrompt(englishPrompt, styleKey) {
  const base = (englishPrompt || '').trim().replace(/\s+/g, ' ');
  const style = STYLE_WORDS[styleKey] || '';
  const parts = [base];
  if (style && !base.toLowerCase().includes(style.toLowerCase())) parts.push(style);
  // نضيف منع النص والعلامات بس، ولو المستخدم ما ذكرهمش بنفسه
  if (!/\b(no text|without text|no watermark|no logo)\b/i.test(base)) {
    parts.push('no text, no watermark, no logo');
  }
  return parts.join(', ');
}

/* ============================================================
   Gradio Space call
   ============================================================ */

async function runGradioModel(model, prompt, seed, w, h, onStatus) {
  const base = 'https://' + model.space + '.hf.space/gradio_api/call/infer';
  const payload = { data: model.build(prompt, seed, w, h) };

  const callRes = await withTimeout(
    fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
    20000, model.id + ':queue'
  );
  if (!callRes.ok) throw new Error(model.id + ':queue_http_' + callRes.status);
  const { event_id: eventId } = await callRes.json();
  if (!eventId) throw new Error(model.id + ':no_event');

  if (onStatus) onStatus('بيولّد بـ ' + model.name + '…');

  const streamRes = await withTimeout(
    fetch(base + '/' + eventId),
    model.timeout, model.id + ':run'
  );
  if (!streamRes.ok) throw new Error(model.id + ':stream_http_' + streamRes.status);

  const text = await streamRes.text();
  if (/event:\s*error/.test(text)) throw new Error(model.id + ':model_error');

  let fileUrl = null;
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue;
    try {
      const arr = JSON.parse(line.slice(5).trim());
      const first = arr && arr[0];
      if (first && typeof first === 'object' && first.url) fileUrl = first.url;
    } catch (_) { /* سطر مش JSON */ }
  }
  if (!fileUrl) throw new Error(model.id + ':no_image');

  const imgRes = await withTimeout(fetch(fileUrl), 30000, model.id + ':download');
  if (!imgRes.ok) throw new Error(model.id + ':download_http_' + imgRes.status);
  return await imgRes.blob();
}

/* ============================================================
   Pollinations
   ============================================================ */

async function runPollinations(model, prompt, seed, w, h) {
  const cap = 768;
  const scale = Math.min(1, cap / Math.max(w, h));
  const pw = Math.max(256, Math.round(w * scale / 8) * 8);
  const ph = Math.max(256, Math.round(h * scale / 8) * 8);
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) +
    `?width=${pw}&height=${ph}&seed=${seed}&model=sana&nologo=true&referrer=sawwarli`;

  const res = await withTimeout(fetch(url), model.timeout, model.id);
  if (!res.ok) {
    if (res.status === 402) throw new Error(model.id + ':rate_limited');
    throw new Error(model.id + ':http_' + res.status);
  }
  const blob = await res.blob();
  if (!(blob.type || '').startsWith('image/')) throw new Error(model.id + ':not_image');
  return blob;
}

/* ============================================================
   الواجهة الرئيسية: جرّب كل موديل لحد ما واحد ينجح
   ============================================================ */

async function generateImage({ prompt, sizeKey, styleKey, seed, onStatus, onAttempt }) {
  const size = SIZES[sizeKey] || SIZES.square;
  const attempts = [];

  for (const model of MODEL_CHAIN) {
    if (onAttempt) onAttempt(model, attempts);
    try {
      const blob = model.kind === 'gradio'
        ? await runGradioModel(model, prompt, seed, size.w, size.h, onStatus)
        : await runPollinations(model, prompt, seed, size.w, size.h);

      if (!(await isValidImage(blob))) throw new Error(model.id + ':bad_image');

      attempts.push({ model: model.name, ok: true });
      return { blob, model: model.name, modelId: model.id, attempts, size };
    } catch (err) {
      attempts.push({ model: model.name, ok: false, reason: String(err.message || err) });
      // Pollinations لو قال rate limit، مش هنعيد المحاولة عليه
      await sleep(250);
    }
  }

  const err = new Error('all_models_failed');
  err.attempts = attempts;
  throw err;
}

/* تصدير للاستخدام في app.js */
window.Sawwarli = {
  SIZES, STYLE_WORDS, MODEL_CHAIN,
  toEnglishPrompt, buildFinalPrompt, generateImage
};

/* ============================================================
   وصف الصورة المرفوعة (اختياري)
   لو مفيش كوتا، بيرجع نص فاضي والموقع يكمّل بطلب المستخدم لوحده
   ============================================================ */

const CAPTION_SPACES = [
  { space: 'hysts/image-captioning-with-blip', fn: 'predict' },
  { space: 'radames/Candle-BLIP-Image-Captioning', fn: 'caption_image' }
];

async function uploadToSpace(space, file) {
  const fd = new FormData();
  fd.append('files', file, file.name || 'photo.jpg');
  const res = await withTimeout(
    fetch('https://' + space.replace('/', '-').replace(/_/g, '-').toLowerCase() + '.hf.space/gradio_api/upload', {
      method: 'POST', body: fd
    }), 20000, 'upload');
  if (!res.ok) throw new Error('upload_http_' + res.status);
  const paths = await res.json();
  if (!paths || !paths[0]) throw new Error('upload_empty');
  return paths[0];
}

async function describeImage(file) {
  for (const cfg of CAPTION_SPACES) {
    try {
      const sub = cfg.space.replace('/', '-').replace(/_/g, '-').toLowerCase();
      const path = await uploadToSpace(cfg.space, file);
      const callRes = await withTimeout(fetch(
        'https://' + sub + '.hf.space/gradio_api/call/' + cfg.fn, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: [{ path }, ''] })
        }), 20000, 'caption:queue');
      if (!callRes.ok) continue;
      const { event_id: eventId } = await callRes.json();
      if (!eventId) continue;
      const streamRes = await withTimeout(fetch(
        'https://' + sub + '.hf.space/gradio_api/call/' + cfg.fn + '/' + eventId), 25000, 'caption:run');
      const text = await streamRes.text();
      if (/event:\s*error/.test(text)) continue;
      for (const line of text.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          const arr = JSON.parse(line.slice(5).trim());
          const val = arr && arr[0];
          if (typeof val === 'string' && val.length > 6) return val.trim();
        } catch (_) {}
      }
    } catch (_) { /* جرّب اللي بعده */ }
  }
  return '';
}

window.Sawwarli.describeImage = describeImage;
