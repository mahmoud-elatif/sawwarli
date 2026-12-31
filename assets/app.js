/* ============================================================
   صوّرلي — واجهة الاستخدام
   ============================================================ */

(function () {
  'use strict';

  const { SIZES, toEnglishPrompt, buildFinalPrompt, generateImage } = window.Sawwarli;

  const $ = (sel) => document.querySelector(sel);
  const el = {
    tabs: [ $('#tab-generate'), $('#tab-edit') ],
    panels: { generate: $('#panel-generate'), edit: $('#panel-edit') },
    prompt: $('#prompt'),
    counter: $('#counter'),
    examples: $('#examples'),
    sizes: $('#sizes'),
    styles: $('#styles'),
    editStyles: $('#edit-styles'),
    btnGenerate: $('#btn-generate'),
    status: $('#status'),
    editStatus: $('#edit-status'),
    dropzone: $('#dropzone'),
    fileInput: $('#file-input'),
    dzEmpty: $('#dz-empty'),
    dzPreview: $('#dz-preview'),
    previewImg: $('#preview-img'),
    dzRemove: $('#dz-remove'),
    editPrompt: $('#edit-prompt'),
    btnEdit: $('#btn-edit'),
    result: $('#result'),
    resultImg: $('#result-img'),
    frame: $('#frame'),
    modelTag: $('#model-tag'),
    finalPrompt: $('#final-prompt'),
    btnDownload: $('#btn-download'),
    btnAgain: $('#btn-again'),
    btnCopy: $('#btn-copy'),
    enBox: $('#en-box'),
    enPrompt: $('#en-prompt'),
    viaTag: $('#via-tag'),
    btnRetranslate: $('#btn-retranslate'),
    btnEditPrompt: $('#btn-edit-prompt')
  };

  const state = {
    size: 'square',
    style: 'realistic',
    editStyle: 'keep',
    file: null,
    last: null,
    lastArabic: '',
    busy: false,
    seed: () => Math.floor(Math.random() * 2147483000)
  };

  /* ---------- helpers ---------- */
  function setStatus(node, text, kind) {
    node.className = 'status' + (kind ? ' is-' + kind : '');
    node.innerHTML = '';
    if (!text) return;
    if (kind === 'busy' || kind === undefined) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      node.appendChild(dot);
    }
    node.appendChild(document.createTextNode(text));
  }

  function setBusy(btn, busy) {
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    const label = btn.querySelector('.btn-label');
    if (label) label.textContent = busy ? 'لحظة…' : btn.dataset.label;
  }

  function showResult(blob, modelName, promptText) {
    if (state.last && state.last.url) URL.revokeObjectURL(state.last.url);
    const url = URL.createObjectURL(blob);
    state.last = { blob, url, modelName, promptText };
    el.resultImg.src = url;
    el.frame.classList.add('is-ready');
    el.modelTag.textContent = 'اتعملت بـ ' + modelName;
    el.finalPrompt.textContent = promptText;
    el.result.classList.remove('is-hidden');
    el.result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetResultFrame() {
    el.frame.classList.remove('is-ready');
    el.resultImg.removeAttribute('src');
  }

  /* ---------- tabs ---------- */
  el.tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      el.tabs.forEach(t => { t.classList.remove('is-active'); t.setAttribute('aria-selected', 'false'); });
      tab.classList.add('is-active');
      tab.setAttribute('aria-selected', 'true');
      const key = i === 0 ? 'generate' : 'edit';
      el.panels.generate.classList.toggle('is-hidden', key !== 'generate');
      el.panels.edit.classList.toggle('is-hidden', key !== 'edit');
    });
  });

  /* ---------- prompt box ---------- */
  el.prompt.addEventListener('input', () => {
    el.counter.textContent = el.prompt.value.length + ' / 600';
  });

  el.examples.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-example]');
    if (!btn) return;
    el.prompt.value = btn.dataset.example;
    el.counter.textContent = el.prompt.value.length + ' / 600';
    el.prompt.focus();
  });

  /* ---------- selectors ---------- */
  el.sizes.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-size]');
    if (!btn) return;
    el.sizes.querySelectorAll('.seg').forEach(b => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.size = btn.dataset.size;
    applyFrameRatio(state.size);
  });

  const RATIOS = { square: [1, '1/1'], story: [9 / 16, '9/16'], post: [4 / 5, '4/5'] };
  function applyFrameRatio(sizeKey) {
    const r = RATIOS[sizeKey] || RATIOS.square;
    el.frame.style.setProperty('--ratio', r[0]);
    el.frame.style.setProperty('--ar', r[1]);
  }
  applyFrameRatio('square');

  function bindChips(container, onPick) {
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-style]');
      if (!btn) return;
      container.querySelectorAll('.chip').forEach(b => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      onPick(btn.dataset.style);
    });
  }
  bindChips(el.styles, (v) => { state.style = v; });
  bindChips(el.editStyles, (v) => { state.editStyle = v; });

  /* ---------- generate ---------- */
  el.btnGenerate.dataset.label = 'اعمل الصورة';
  el.btnEdit.dataset.label = 'عدّل الصورة';

  async function runGeneration() {
    if (state.busy) return;
    const text = el.prompt.value.trim();
    if (text.length < 3) {
      setStatus(el.status, 'اكتب الأول عايز صورة إيه 🙂', 'error');
      el.prompt.focus();
      return;
    }

    state.busy = true;
    setBusy(el.btnGenerate, true);
    resetResultFrame();

    try {
      let english = '';
      let via = '';

      // لو المستخدم ظبّط البرومبت الإنجليزي بنفسه، ده المصدر
      const editedOk = !el.enBox.classList.contains('is-hidden') &&
                       state.lastArabic === text &&
                       el.enPrompt.value.trim().length > 3;

      if (editedOk) {
        english = el.enPrompt.value.trim();
        via = 'edited';
        setStatus(el.status, 'بنولّد الصورة من البرومبت اللي عدّلته…', 'busy');
      } else {
        setStatus(el.status, 'بنحوّل كلامك لبرومبت إنجليزي دقيق…', 'busy');
        const tr = await toEnglishPrompt(text);
        english = tr.text;
        via = tr.via;
        el.enPrompt.value = english;
        el.enBox.classList.remove('is-hidden');
        state.lastArabic = text;
        el.viaTag.textContent = tr.via === 'llm' ? 'من الموديل'
          : tr.via === 'mymemory' ? 'ترجمة سريعة'
          : tr.via === 'cache' ? 'محفوظة' : 'زي ما هو';
        if (tr.translateFailed) {
          setStatus(el.status, 'الترجمة وقعت، بنولّد بالنص زي ما هو…', 'busy');
        } else {
          setStatus(el.status, 'بنولّد الصورة…', 'busy');
        }
      }

      const finalPrompt = buildFinalPrompt(english, state.style);
      const result = await generateImage({
        prompt: finalPrompt,
        sizeKey: state.size,
        styleKey: state.style,
        seed: state.seed(),
        onStatus: (msg) => setStatus(el.status, msg, 'busy'),
        onAttempt: (model, attempts) => {
          if (attempts.length) setStatus(el.status, 'موديل ' + attempts[attempts.length - 1].model + ' ماجابش نتيجة، بنجرّب ' + model.name + '…', 'busy');
        }
      });

      showResult(result.blob, result.model, finalPrompt);
      setStatus(el.status, 'الصورة جاهزة ✓', 'ok');
    } catch (err) {
      console.error(err);
      const tries = (err.attempts || []).map(a => a.model).join('، ');
      setStatus(el.status,
        'مقدرناش نولّد الصورة دلوقتي' + (tries ? ' (جرّبنا: ' + tries + ')' : '') + '. استنى شوية وجرّب تاني.',
        'error');
    } finally {
      state.busy = false;
      setBusy(el.btnGenerate, false);
    }
  }

  el.btnGenerate.addEventListener('click', runGeneration);

  el.btnAgain.addEventListener('click', () => {
    if (!state.busy) runGeneration();
  });

  /* ---------- download ---------- */
  el.btnDownload.addEventListener('click', async () => {
    if (!state.last) return;
    const size = SIZES[state.size] || SIZES.square;
    try {
      const bmp = await createImageBitmap(state.last.blob);
      const canvas = document.createElement('canvas');
      const target = size.out;
      const scale = Math.min(target.w / bmp.width, target.h / bmp.height);
      canvas.width = target.w;
      canvas.height = target.h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const dw = Math.round(bmp.width * scale);
      const dh = Math.round(bmp.height * scale);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, Math.round((target.w - dw) / 2), Math.round((target.h - dh) / 2), dw, dh);

      canvas.toBlob((outBlob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(outBlob);
        a.download = 'sawwarli-' + state.size + '-' + Date.now() + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }, 'image/png', 0.95);
    } catch (e) {
      // لو المتصفح رفض canvas، نفتح الصورة في تاب جديد للتحميل اليدوي
      window.open(state.last.url, '_blank');
    }
  });

  el.btnCopy.addEventListener('click', async () => {
    if (!state.last) return;
    try {
      await navigator.clipboard.writeText(state.last.promptText);
      const old = el.btnCopy.textContent;
      el.btnCopy.textContent = 'اتنسخ ✓';
      setTimeout(() => { el.btnCopy.textContent = old; }, 1600);
    } catch (_) { /* ignore */ }
  });

  /* ---------- upload ---------- */
  function pickFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setStatus(el.editStatus, 'الملف ده مش صورة. اختار JPG أو PNG.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setStatus(el.editStatus, 'الصورة كبيرة (لحد ٨ ميجا).', 'error');
      return;
    }
    state.file = file;
    el.previewImg.src = URL.createObjectURL(file);
    el.dzEmpty.classList.add('is-hidden');
    el.dzPreview.classList.remove('is-hidden');
    setStatus(el.editStatus, '', '');
  }

  el.dropzone.addEventListener('click', (e) => {
    if (e.target === el.dzRemove) return;
    el.fileInput.click();
  });
  el.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
  });
  el.fileInput.addEventListener('change', () => pickFile(el.fileInput.files[0]));
  el.dzRemove.addEventListener('click', (e) => {
    e.stopPropagation();
    state.file = null;
    el.fileInput.value = '';
    el.previewImg.removeAttribute('src');
    el.dzPreview.classList.add('is-hidden');
    el.dzEmpty.classList.remove('is-hidden');
  });

  ['dragenter', 'dragover'].forEach(ev => el.dropzone.addEventListener(ev, (e) => {
    e.preventDefault(); el.dropzone.classList.add('is-over');
  }));
  ['dragleave', 'drop'].forEach(ev => el.dropzone.addEventListener(ev, (e) => {
    e.preventDefault(); el.dropzone.classList.remove('is-over');
  }));
  el.dropzone.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    pickFile(f);
  });

  /* ---------- edit ---------- */
  el.btnEdit.addEventListener('click', async () => {
    if (state.busy) return;
    if (!state.file) {
      setStatus(el.editStatus, 'ارفع صورة الأول.', 'error');
      return;
    }
    const instruction = el.editPrompt.value.trim();
    if (instruction.length < 3) {
      setStatus(el.editStatus, 'اكتب عايز تعمل إيه في الصورة.', 'error');
      el.editPrompt.focus();
      return;
    }

    state.busy = true;
    setBusy(el.btnEdit, true);
    resetResultFrame();

    try {
      setStatus(el.editStatus, 'بنفهم الصورة وطلبك…', 'busy');
      const described = await window.Sawwarli.describeImage(state.file);
      if (!described) {
        setStatus(el.editStatus, 'مش قادرين نوصف الصورة دلوقتي، فهنولّد نسخة جديدة من طلبك…', 'busy');
      }
      const { text: english } = await toEnglishPrompt(instruction);

      const styleWords = window.Sawwarli.STYLE_WORDS[state.editStyle] || '';
      const base = [english, styleWords].filter(Boolean).join(', ');
      const finalPrompt = described
        ? base + '. The scene: ' + described + '. Same main subject, reimagined, highly detailed, no text, no watermark'
        : base + ', photo reimagined, highly detailed, no text, no watermark';

      const result = await generateImage({
        prompt: finalPrompt,
        sizeKey: state.size,
        styleKey: state.editStyle,
        seed: state.seed(),
        onStatus: (msg) => setStatus(el.editStatus, msg, 'busy')
      });

      showResult(result.blob, result.model, finalPrompt);
      setStatus(el.editStatus, 'الصورة الجديدة جاهزة ✓', 'ok');
    } catch (err) {
      console.error(err);
      setStatus(el.editStatus, 'مقدرناش نعدّل الصورة دلوقتي. جرّب تاني بعد شوية.', 'error');
    } finally {
      state.busy = false;
      setBusy(el.btnEdit, false);
    }
  });


  /* ---------- english prompt controls ---------- */
  el.btnRetranslate.addEventListener('click', async () => {
    const text = el.prompt.value.trim();
    if (!text || state.busy) return;
    try {
      const cache = JSON.parse(localStorage.getItem('sawwarli_tr_v1') || '{}');
      delete cache[text.trim().toLowerCase()];
      localStorage.setItem('sawwarli_tr_v1', JSON.stringify(cache));
    } catch (_) {}
    state.lastArabic = '';
    el.enBox.classList.add('is-hidden');
    runGeneration();
  });

  el.btnEditPrompt.addEventListener('click', () => {
    el.enBox.classList.remove('is-hidden');
    el.enPrompt.focus();
    el.enPrompt.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  /* ---------- feedback ---------- */
  const FB = {
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSdNa2hLKK7e43xDaVec2FCIwpwgdaVSZIbdV5OS5eCMjiiUhQ/formResponse',
    entry: 'entry.1526393231',
    cooldownMs: 60 * 1000,
    key: 'sawwarli_fb_ts'
  };

  const fbModal = document.getElementById('fb-modal');
  const fbForm = document.getElementById('fb-form');
  const fbMessage = document.getElementById('fb-message');
  const fbName = document.getElementById('fb-name');
  const fbPhone = document.getElementById('fb-phone');
  const fbHp = document.getElementById('fb-hp');
  const fbStatus = document.getElementById('fb-status');
  const fbSend = document.getElementById('fb-send');

  function openFeedback() {
    fbModal.classList.remove('is-hidden');
    fbStatus.textContent = '';
    fbStatus.className = 'fb-status';
    setTimeout(() => fbMessage.focus(), 50);
  }
  function closeFeedback() {
    fbModal.classList.add('is-hidden');
  }

  ['btn-feedback', 'link-feedback'].forEach((id) => {
    const el2 = document.getElementById(id);
    if (el2) el2.addEventListener('click', (e) => { e.preventDefault(); openFeedback(); });
  });
  document.getElementById('fb-close').addEventListener('click', closeFeedback);
  fbModal.addEventListener('click', (e) => { if (e.target === fbModal) closeFeedback(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFeedback(); });

  fbForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (fbHp.value) return; // بوت

    const msg = fbMessage.value.trim();
    if (msg.length < 3) {
      fbStatus.textContent = 'اكتب رأيك الأول 🙂';
      fbStatus.className = 'fb-status err';
      return;
    }

    const last = Number(localStorage.getItem(FB.key) || 0);
    const now = Date.now();
    if (now - last < FB.cooldownMs) {
      const wait = Math.ceil((FB.cooldownMs - (now - last)) / 1000);
      fbStatus.textContent = 'استنى ' + wait + ' ثانية قبل ما تبعت تاني.';
      fbStatus.className = 'fb-status err';
      return;
    }

    let body = msg;
    const nm = fbName.value.trim();
    const ph = fbPhone.value.trim();
    if (nm) body += '\n— الاسم: ' + nm;
    if (ph) body += '\n— الرقم: ' + ph;
    body += '\n— الصفحة: ' + location.origin + location.pathname;

    const data = new URLSearchParams();
    data.append(FB.entry, body);
    data.append('fvv', '1');
    data.append('pageHistory', '0');

    fbSend.disabled = true;
    fbStatus.textContent = 'بنبعت…';
    fbStatus.className = 'fb-status';

    try {
      await fetch(FB.url, { method: 'POST', mode: 'no-cors', body: data });
      localStorage.setItem(FB.key, String(Date.now()));
      fbMessage.value = '';
      fbName.value = '';
      fbPhone.value = '';
      fbStatus.textContent = 'شكرًا! وصلتنا ملاحظتك ✓';
      fbStatus.className = 'fb-status ok';
      setTimeout(closeFeedback, 1800);
    } catch (err) {
      fbStatus.textContent = 'مقدرناش نبعت دلوقتي. جرّب تاني بعد شوية.';
      fbStatus.className = 'fb-status err';
    } finally {
      fbSend.disabled = false;
    }
  });

})();
